import { isSyncableKey, SYNC_STATE_KEY } from "./keys";
import { mergeEntries, recordHashes, sameValue, type LocalEntry, type RemoteRow } from "./merge";
import { onLocalWrite, readSyncBase, readSyncMeta, writeSyncBase, writeSyncMeta } from "./meta";

/**
 * מנוע סנכרון "מראה מפתח-ערך": כל מפתח localStorage מסונכרן הוא שורה אחת
 * ב-dp_user_kv. הלקוח (Supabase או זיוף בבדיקות) מוזרק דרך CloudSyncClient.
 *
 * syncNow: משיכה → מיזוג → דחיפה → החלה מקומית → עדכון "הבסיס" → שמירת מצב.
 * הדחיפה לפני ההחלה בכוונה: אם הרשת נופלת באמצע, שום דבר מקומי לא השתנה.
 * לעולם לא זורק — מחזיר SyncStatus.
 *
 * הבסיס (meta.ts, readSyncBase) מתעדכן רק למפתחות שבסוף הסנכרון זהים במכשיר
 * ובענן — כך שינוי מקומי שהשרת דחה (מכשיר אחר כתב באמצע) או שלא הוחל (המשתמש
 * ערך באמצע) נשאר "שינוי מול הבסיס" וממוזג בסנכרון הבא, ולא נבלע בשקט.
 */

export interface CloudSyncClient {
  /** מזהה המשתמש המחובר, או null. */
  getUserId(): Promise<string | null>;
  /** כל השורות של המשתמש (כולל tombstones). */
  pullAll(): Promise<RemoteRow[]>;
  /** upsert; השרת מתעלם משורה שזמנה ישן משל השורה הקיימת. מחזיר את
   * המפתחות שנכתבו בפועל (void = כולם). */
  push(rows: RemoteRow[]): Promise<string[] | void>;
}

export type SyncStatus =
  | { state: "idle" }
  | { state: "not-configured" }
  | { state: "signed-out" }
  | { state: "syncing" }
  /** יש שינויים מהענן, והמשתמש באמצע מילוי טופס — יוחלו כשיסיים. */
  | { state: "deferred" }
  | { state: "ok"; at: number; pulled: number; pushed: number }
  | { state: "error"; reason: "different-user" | "offline" | "failed"; message: string; at: number };

export interface SyncDeviceState {
  userId?: string;
  lastSyncedAt?: number;
}

export interface SyncEnv {
  storage?: Storage;
  now?: () => number;
  /** נקרא אחרי החלת שינויים מהענן (ברירת מחדל: LOCAL_DATA_CHANGED_EVENT). */
  onApplied?: (keys: string[]) => void;
  /** האם מותר עכשיו להחיל שינויים מהענן (false = המשתמש באמצע טופס). */
  canApply?: () => boolean;
}

let defaultEnv: SyncEnv = {};
/** ברירות-מחדל לכל קריאה ל-syncNow (גם מכפתור "סנכרן עכשיו") — נקבע ב-runner. */
export function configureSyncEnv(env: SyncEnv) {
  defaultEnv = env;
}

// אותו שם-אירוע כמו LOCAL_DATA_CHANGED_EVENT ב-wallet-data.ts — מחרוזת
// מפורשת (לא import) כדי לא למשוך את wallet-data ותלויותיו למנוע.
const LOCAL_DATA_CHANGED_EVENT = "design-preview-local-data-changed";

function defaultOnApplied(keys: string[]) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LOCAL_DATA_CHANGED_EVENT, { detail: { key: "cloud-sync", keys } }));
}

// ============================== מצב-מכשיר ==============================

export function readSyncDeviceState(store: Storage): SyncDeviceState {
  try {
    const parsed: unknown = JSON.parse(store.getItem(SYNC_STATE_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const p = parsed as Record<string, unknown>;
    return {
      userId: typeof p.userId === "string" ? p.userId : undefined,
      lastSyncedAt: typeof p.lastSyncedAt === "number" ? p.lastSyncedAt : undefined,
    };
  } catch {
    return {};
  }
}

function writeSyncDeviceState(store: Storage, state: SyncDeviceState) {
  store.setItem(SYNC_STATE_KEY, JSON.stringify(state));
}

// ============================== סטטוס (ל-UI) ==============================

let currentStatus: SyncStatus = { state: "idle" };
const statusListeners = new Set<() => void>();

export function getSyncStatus(): SyncStatus {
  return currentStatus;
}
export function subscribeSyncStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}
export function setSyncStatus(status: SyncStatus) {
  currentStatus = status;
  for (const l of statusListeners) l();
}

// ============================== איסוף מקומי ==============================

interface LocalSnapshotItem {
  entry: LocalEntry;
  raw: string | null;
  metaT: number | undefined;
}

export function collectLocal(store: Storage): Map<string, LocalSnapshotItem> {
  const meta = readSyncMeta(store);
  const out = new Map<string, LocalSnapshotItem>();
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k != null) keys.push(k);
  }
  for (const key of keys) {
    if (!isSyncableKey(key)) continue;
    const raw = store.getItem(key);
    if (raw == null) continue;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      continue; // ערך שאינו JSON (לא נכתב דרך saveJSON) — לא מסונכרן
    }
    const m = meta[key];
    const entry: LocalEntry = { value, updatedAt: m?.t ?? 0, deleted: false };
    if (m?.def) entry.isDefault = true;
    out.set(key, { entry, raw, metaT: m?.t });
  }
  for (const [key, m] of Object.entries(meta)) {
    if (!m.d || out.has(key) || !isSyncableKey(key)) continue;
    out.set(key, { entry: { value: null, updatedAt: m.t, deleted: true }, raw: null, metaT: m.t });
  }
  return out;
}

// ============================== syncNow ==============================

function hebrewError(err: unknown): SyncStatus & { state: "error" } {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const detail = err instanceof Error ? err.message : String(err);
  if (detail.includes("dp_quota_exceeded")) {
    return { state: "error", reason: "failed", message: "נגמר המקום בגיבוי בענן (יותר מדי נתונים בחשבון). הנתונים במכשיר לא נפגעו, אבל השינויים האחרונים לא גובו.", at: Date.now() };
  }
  return offline
    ? { state: "error", reason: "offline", message: "אין חיבור לאינטרנט — הנתונים יסונכרנו כשהחיבור יחזור.", at: Date.now() }
    : { state: "error", reason: "failed", message: `הסנכרון נכשל (${detail}). הנתונים במכשיר לא נפגעו.`, at: Date.now() };
}

interface RunResult {
  status: SyncStatus;
  /** השרת דחה חלק מהשורות (מכשיר אחר כתב באמצע) — צריך סנכרון נוסף. */
  resync?: boolean;
}

function parseRaw(raw: string | null): { ok: true; value: unknown } | { ok: false } {
  if (raw == null) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

async function runSync(client: CloudSyncClient, env: SyncEnv): Promise<RunResult> {
  const store = env.storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  const now = env.now ?? Date.now;
  if (!store) return { status: { state: "not-configured" } };
  try {
    const userId = await client.getUserId();
    if (!userId) return { status: { state: "signed-out" } };

    const device = readSyncDeviceState(store);
    if (device.userId && device.userId !== userId) {
      // הנתונים במכשיר שייכים לחשבון אחר — מיזוג היה מערבב נתונים פרטיים של שני אנשים.
      return { status: { state: "error", reason: "different-user", message: "המכשיר הזה כבר מסונכרן עם חשבון אחר, ולכן הגיבוי לענן מושבת בו כדי לא לערבב נתונים.", at: now() } };
    }
    const firstSync = !device.userId;

    const snapshot = collectLocal(store);
    const remote = await client.pullAll();
    const localEntries = new Map<string, LocalEntry>();
    for (const [k, item] of snapshot) localEntries.set(k, item.entry);
    const { toPushRemote, toApplyLocal } = mergeEntries(localEntries, remote, { firstSync, now: now(), bases: readSyncBase(store) });

    // יש מה להחיל, אבל המשתמש באמצע טופס: לא דוחפים ולא מחילים כלום עכשיו
    // (מסך פתוח עם נתונים ישנים בזיכרון היה דורס את מה שנמשך). ננסה שוב אחר כך.
    if (toApplyLocal.length && env.canApply && !env.canApply()) return { status: { state: "deferred" } };

    let accepted: Set<string> | null = null;
    if (toPushRemote.length) {
      const written = await client.push(toPushRemote);
      if (Array.isArray(written)) accepted = new Set(written);
    }
    const isAccepted = (key: string) => accepted === null || accepted.has(key);
    const rejected = toPushRemote.filter((row) => !isAccepted(row.key)).map((row) => row.key);

    // מכאן — רק כתיבות מקומיות, סינכרוניות (אחרי שהענן עודכן בהצלחה).
    const storedMeta = readSyncMeta(store); // מה שבאמת שמור עכשיו — לבדיקת "שונה בזמן הסנכרון"
    const meta = { ...storedMeta };
    // מה שיש עכשיו בענן לכל מפתח, לפי מה שידוע לנו.
    const finalRemote = new Map<string, RemoteRow>();
    for (const row of remote) finalRemote.set(row.key, row);
    for (const row of toPushRemote) {
      if (!isAccepted(row.key)) continue; // נדחה — המטא והבסיס לא מתקדמים, הסנכרון הבא ימזג
      finalRemote.set(row.key, row);
      const cur = meta[row.key];
      if (!cur || cur.t < row.updatedAt) meta[row.key] = row.deleted ? { t: row.updatedAt, d: true } : row.isDefault ? { t: row.updatedAt, def: true } : { t: row.updatedAt };
    }

    const applied: string[] = [];
    for (const item of toApplyLocal) {
      const before = snapshot.get(item.key);
      // המשתמש שינה את המפתח בזמן שהסנכרון רץ — לא דורסים; הסנכרון הבא יכריע.
      if ((store.getItem(item.key) ?? null) !== (before?.raw ?? null) || storedMeta[item.key]?.t !== before?.metaT) continue;
      if (item.deleted) {
        if (store.getItem(item.key) != null) store.removeItem(item.key);
        meta[item.key] = { t: item.updatedAt, d: true };
      } else {
        store.setItem(item.key, JSON.stringify(item.value));
        meta[item.key] = item.isDefault ? { t: item.updatedAt, def: true } : { t: item.updatedAt };
      }
      applied.push(item.key);
    }

    // הבסיס: רק למפתחות שבסוף זהים במכשיר ובענן.
    const base = readSyncBase(store);
    for (const [key, row] of finalRemote) {
      if (!isSyncableKey(key)) continue;
      const raw = store.getItem(key);
      if (row.deleted) {
        if (raw == null) delete base[key];
        continue;
      }
      const parsed = parseRaw(raw);
      if (!parsed.ok || !sameValue(parsed.value, row.value)) continue;
      const hashes = recordHashes(row.value);
      if (hashes) base[key] = { h: hashes };
      else delete base[key];
      // הערך כבר זהה לענן — כבר לא "ברירת-מחדל שלא ראתה את הענן".
      if (!row.isDefault && meta[key]?.def) meta[key] = { t: meta[key]!.t };
    }
    writeSyncBase(base, store);
    writeSyncMeta(meta, store);
    const at = now();
    writeSyncDeviceState(store, { userId, lastSyncedAt: at });
    if (applied.length) (env.onApplied ?? defaultOnApplied)(applied);
    return { status: { state: "ok", at, pulled: applied.length, pushed: toPushRemote.length - rejected.length }, resync: rejected.length > 0 };
  } catch (err) {
    console.error("cloud sync failed:", err);
    return { status: hebrewError(err) };
  }
}

/** שורות שנדחו → סנכרון נוסף (משיכה של מה שהמכשיר האחר כתב + מיזוג). */
const MAX_RESYNC = 3;

async function runSyncWithRetries(client: CloudSyncClient, env: SyncEnv): Promise<SyncStatus> {
  let result = await runSync(client, env);
  for (let i = 0; i < MAX_RESYNC && result.resync; i++) result = await runSync(client, env);
  return result.status;
}

let inFlight: Promise<SyncStatus> | null = null;
let queued: Promise<SyncStatus> | null = null;

/**
 * סנכרון יחיד בכל רגע: קריאה בזמן שסנכרון רץ מתוזמנת פעם אחת אחריו (כמה
 * קריאות כאלה מתאחדות לאחת). מעדכן את סטטוס-ה-UI.
 */
export function syncNow(client: CloudSyncClient, env: SyncEnv = {}): Promise<SyncStatus> {
  if (!inFlight) {
    setSyncStatus({ state: "syncing" });
    inFlight = runSyncWithRetries(client, { ...defaultEnv, ...env }).then((status) => {
      inFlight = null;
      setSyncStatus(status);
      return status;
    });
    return inFlight;
  }
  if (!queued) {
    queued = inFlight.then(() => {
      queued = null;
      return syncNow(client, env);
    });
  }
  return queued;
}

// ============================== סנכרון אוטומטי ==============================

export interface Debouncer {
  trigger(): void;
  cancel(): void;
}

export function createDebouncer(fn: () => void, ms: number): Debouncer {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    trigger() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, ms);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

export interface AutoSyncOptions {
  /** מנוי לשינויי התחברות; cb(true) בכל פעם שיש משתמש מחובר. */
  subscribeAuth: (cb: (signedIn: boolean) => void) => () => void;
  debounceMs?: number;
  /** לאירועי "online" ו-"focus" (ברירת מחדל: window). */
  eventTarget?: EventTarget;
  /** לאירוע "visibilitychange" (ברירת מחדל: document). */
  visibilityTarget?: EventTarget;
  /** האם הדף גלוי (ברירת מחדל: document.visibilityState). */
  isVisible?: () => boolean;
  /** משיכה מחזורית כשהדף גלוי (ברירת מחדל: 5 דקות; 0 = כבוי). */
  periodicMs?: number;
  /** מרווח מינימלי בין משיכות בחזרה לחזית (ברירת מחדל: 30 שניות). */
  focusThrottleMs?: number;
  /** ניסיון חוזר כשההחלה נדחתה כי המשתמש באמצע טופס (ברירת מחדל: 5 שניות). */
  deferRetryMs?: number;
  env?: SyncEnv;
}

/**
 * משיכה בהתחברות, בחזרת רשת, בחזרה לאפליקציה (focus / visibilitychange)
 * ומחזורית מתונה כשהדף גלוי; דחיפה מושהית אחרי כל שינוי מקומי — רק כשיש
 * משתמש מחובר. מחזיר פונקציית ניקוי.
 */
export function startAutoSync(client: CloudSyncClient, options: AutoSyncOptions): () => void {
  let signedIn = false;
  let lastRunAt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const isVisible = options.isVisible ?? (() => typeof document === "undefined" || document.visibilityState !== "hidden");
  const run = () => {
    if (!signedIn) return;
    lastRunAt = Date.now();
    void syncNow(client, options.env).then((status) => {
      if (status.state !== "deferred" || retryTimer) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        run();
      }, options.deferRetryMs ?? 5000);
    });
  };
  const debouncer = createDebouncer(run, options.debounceMs ?? 4000);

  const unsubscribeAuth = options.subscribeAuth((next) => {
    const wasSignedIn = signedIn;
    signedIn = next;
    if (next && !wasSignedIn) run(); // רק במעבר להתחברות, לא בכל רענון-טוקן
    if (!next) {
      debouncer.cancel();
      if (wasSignedIn) setSyncStatus({ state: "signed-out" });
    }
  });
  const unsubscribeWrites = onLocalWrite(() => {
    if (signedIn) debouncer.trigger();
  });
  const target = options.eventTarget ?? (typeof window !== "undefined" ? window : undefined);
  const visibilityTarget = options.visibilityTarget ?? (typeof document !== "undefined" ? document : undefined);
  const onOnline = () => run();
  const onForeground = () => {
    if (isVisible() && Date.now() - lastRunAt >= (options.focusThrottleMs ?? 30_000)) run();
  };
  target?.addEventListener("online", onOnline);
  target?.addEventListener("focus", onForeground);
  visibilityTarget?.addEventListener("visibilitychange", onForeground);
  const periodicMs = options.periodicMs ?? 5 * 60_000;
  const periodic =
    periodicMs > 0
      ? setInterval(() => {
          if (isVisible()) run();
        }, periodicMs)
      : null;

  return () => {
    unsubscribeAuth();
    unsubscribeWrites();
    debouncer.cancel();
    if (retryTimer) clearTimeout(retryTimer);
    if (periodic) clearInterval(periodic);
    target?.removeEventListener("online", onOnline);
    target?.removeEventListener("focus", onForeground);
    visibilityTarget?.removeEventListener("visibilitychange", onForeground);
  };
}
