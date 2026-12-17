import { isSyncableKey, SYNC_STATE_KEY } from "./keys";
import { mergeEntries, type LocalEntry, type RemoteRow } from "./merge";
import { onLocalWrite, readSyncMeta, writeSyncMeta } from "./meta";

/**
 * מנוע סנכרון "מראה מפתח-ערך": כל מפתח localStorage מסונכרן הוא שורה אחת
 * ב-dp_user_kv. הלקוח (Supabase או זיוף בבדיקות) מוזרק דרך CloudSyncClient.
 *
 * syncNow: משיכה → מיזוג → דחיפה → החלה מקומית → שמירת מצב. הדחיפה לפני
 * ההחלה בכוונה: אם הרשת נופלת באמצע, שום דבר מקומי לא השתנה. לעולם לא זורק —
 * מחזיר SyncStatus.
 */

export interface CloudSyncClient {
  /** מזהה המשתמש המחובר, או null. */
  getUserId(): Promise<string | null>;
  /** כל השורות של המשתמש (כולל tombstones). */
  pullAll(): Promise<RemoteRow[]>;
  /** upsert; השרת מתעלם משורה שזמנה ישן משל השורה הקיימת. */
  push(rows: RemoteRow[]): Promise<void>;
}

export type SyncStatus =
  | { state: "idle" }
  | { state: "not-configured" }
  | { state: "signed-out" }
  | { state: "syncing" }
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
    out.set(key, { entry: { value, updatedAt: m?.t ?? 0, deleted: false }, raw, metaT: m?.t });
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
  return offline
    ? { state: "error", reason: "offline", message: "אין חיבור לאינטרנט — הנתונים יסונכרנו כשהחיבור יחזור.", at: Date.now() }
    : { state: "error", reason: "failed", message: `הסנכרון נכשל (${detail}). הנתונים במכשיר לא נפגעו.`, at: Date.now() };
}

async function runSync(client: CloudSyncClient, env: SyncEnv): Promise<SyncStatus> {
  const store = env.storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  const now = env.now ?? Date.now;
  if (!store) return { state: "not-configured" };
  try {
    const userId = await client.getUserId();
    if (!userId) return { state: "signed-out" };

    const device = readSyncDeviceState(store);
    if (device.userId && device.userId !== userId) {
      // הנתונים במכשיר שייכים לחשבון אחר — מיזוג היה מערבב נתונים פרטיים של שני אנשים.
      return { state: "error", reason: "different-user", message: "המכשיר הזה כבר מסונכרן עם חשבון אחר, ולכן הגיבוי לענן מושבת בו כדי לא לערבב נתונים.", at: now() };
    }
    const firstSync = !device.userId;

    const snapshot = collectLocal(store);
    const remote = await client.pullAll();
    const localEntries = new Map<string, LocalEntry>();
    for (const [k, item] of snapshot) localEntries.set(k, item.entry);
    const { toPushRemote, toApplyLocal } = mergeEntries(localEntries, remote, { firstSync, now: now() });

    if (toPushRemote.length) await client.push(toPushRemote);

    // מכאן — רק כתיבות מקומיות (אחרי שהענן עודכן בהצלחה).
    const storedMeta = readSyncMeta(store); // מה שבאמת שמור עכשיו — לבדיקת "שונה בזמן הסנכרון"
    const meta = { ...storedMeta };
    for (const row of toPushRemote) {
      const cur = meta[row.key];
      if (!cur || cur.t < row.updatedAt) meta[row.key] = row.deleted ? { t: row.updatedAt, d: true } : { t: row.updatedAt };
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
        meta[item.key] = { t: item.updatedAt };
      }
      applied.push(item.key);
    }
    writeSyncMeta(meta, store);
    const at = now();
    writeSyncDeviceState(store, { userId, lastSyncedAt: at });
    if (applied.length) (env.onApplied ?? defaultOnApplied)(applied);
    return { state: "ok", at, pulled: applied.length, pushed: toPushRemote.length };
  } catch (err) {
    console.error("cloud sync failed:", err);
    return hebrewError(err);
  }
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
    inFlight = runSync(client, env).then((status) => {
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
  /** לאירוע "online" (ברירת מחדל: window). */
  eventTarget?: EventTarget;
  env?: SyncEnv;
}

/**
 * משיכה בהתחברות ובחזרת רשת, ודחיפה מושהית אחרי כל שינוי מקומי — רק כשיש
 * משתמש מחובר. מחזיר פונקציית ניקוי.
 */
export function startAutoSync(client: CloudSyncClient, options: AutoSyncOptions): () => void {
  let signedIn = false;
  const run = () => {
    if (signedIn) void syncNow(client, options.env);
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
  const onOnline = () => run();
  target?.addEventListener("online", onOnline);

  return () => {
    unsubscribeAuth();
    unsubscribeWrites();
    debouncer.cancel();
    target?.removeEventListener("online", onOnline);
  };
}
