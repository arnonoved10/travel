import { isSyncableKey, SYNC_BASE_KEY, SYNC_META_KEY } from "./keys";
import { recordHashes, recordIdOf, type BaseEntry, type BaseMap } from "./merge";

/**
 * זמני-שינוי מקומיים לכל מפתח מסונכרן — הבסיס למיזוג (merge.ts).
 * נשמר כמפתח localStorage אחד (SYNC_META_KEY, לא מסונכרן בעצמו). נקרא
 * ונכתב מחדש בכל חתימה — בלי מטמון בזיכרון בכוונה, כדי ששתי לשוניות פתוחות
 * לא ידרסו זו לזו חתימות עם עותק ישן. המפה קטנה (שורה לכל מפתח), והחתימה
 * קורית רק כשהערך באמת השתנה (ר' saveJSON), כך שזה זול.
 *
 * t = זמן epoch במילישניות (תמיד זמן אמיתי); d = נמחק (tombstone), כדי
 * שמחיקה תסונכרן כמו כתיבה ולא "תחזור" מהענן; def = הערך נוצר במכשיר
 * כברירת-מחדל ולא נערך מאז — לעולם לא גובר על ערך אמיתי מהענן.
 */
export interface SyncMetaEntry {
  t: number;
  d?: true;
  def?: true;
}
export type SyncMeta = Record<string, SyncMetaEntry>;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readSyncMeta(store: Storage | null = storage()): SyncMeta {
  if (!store) return {};
  try {
    const parsed: unknown = JSON.parse(store.getItem(SYNC_META_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: SyncMeta = {};
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      const t = (entry as { t?: unknown } | null)?.t;
      if (typeof t !== "number" || !Number.isFinite(t)) continue;
      const e = entry as { d?: unknown; def?: unknown };
      out[key] = e.d ? { t, d: true } : e.def ? { t, def: true } : { t };
    }
    return out;
  } catch {
    return {};
  }
}

/** כשל בכתיבת המטא לעולם לא מפיל את השמירה עצמה — במקרה הגרוע המפתח ייחשב
 * "ישן" (t=0) ויפסיד לגרסת הענן בסנכרון הבא. */
export function writeSyncMeta(meta: SyncMeta, store: Storage | null = storage()): void {
  if (!store) return;
  try {
    store.setItem(SYNC_META_KEY, JSON.stringify(meta));
  } catch (err) {
    console.error("writeSyncMeta failed:", err);
  }
}

// ============================== בסיס למיזוג תלת-כיווני ==============================

function isStringMap(v: unknown): v is Record<string, string> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");
}

/** הבסיס (hash לכל רשומה בסנכרון האחרון) של מפתחות מסוג מערך-רשומות. */
export function readSyncBase(store: Storage | null = storage()): BaseMap {
  if (!store) return {};
  try {
    const parsed: unknown = JSON.parse(store.getItem(SYNC_BASE_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: BaseMap = {};
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as { h?: unknown; dh?: unknown };
      const clean: BaseEntry = {};
      if (isStringMap(e.h)) clean.h = e.h;
      if (isStringMap(e.dh)) clean.dh = e.dh;
      if (clean.h || clean.dh) out[key] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeSyncBase(base: BaseMap, store: Storage | null = storage()): void {
  if (!store) return;
  try {
    store.setItem(SYNC_BASE_KEY, JSON.stringify(base));
  } catch (err) {
    console.error("writeSyncBase failed:", err);
  }
}

/** רושם רשומות ברירת-מחדל חדשות (שלא היו בערך הקודם ולא בבסיס המסונכרן). */
function recordDefaultRecords(key: string, value: unknown, prevValue: unknown, store: Storage) {
  const hashes = recordHashes(value);
  if (!hashes) return;
  const prevIds = new Set(Array.isArray(prevValue) ? prevValue.map(recordIdOf).filter((x): x is string => x !== null) : []);
  const base = readSyncBase(store);
  const entry: BaseEntry = { ...base[key] };
  const dh = { ...entry.dh };
  let changed = false;
  for (const [id, h] of Object.entries(hashes)) {
    if (prevIds.has(id) || (entry.h && id in entry.h)) continue;
    dh[id] = h;
    changed = true;
  }
  if (!changed) return;
  entry.dh = dh;
  base[key] = entry;
  writeSyncBase(base, store);
}

// ============================== חתימת שינוי מקומי ==============================

type LocalWriteListener = (key: string) => void;
const listeners = new Set<LocalWriteListener>();

/** מאזין לכל שינוי מקומי במפתח מסונכרן (לדחיפה אוטומטית מושהית). */
export function onLocalWrite(listener: LocalWriteListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface StampOptions {
  /** המפתח לא היה קיים ב-localStorage לפני הכתיבה. */
  created?: boolean;
  /** הכתיבה היא השלמת ברירת-מחדל (לא פעולת משתמש), למשל מטבעות-בסיס ביתרה 0. */
  asDefault?: boolean;
  /** הערך החדש והקודם — לרישום רשומות ברירת-המחדל (רק ביצירה/asDefault). */
  value?: unknown;
  prevValue?: unknown;
}

/**
 * חותם שינוי מקומי (כתיבה או מחיקה) במפתח. מונוטוני: אם שעון המכשיר זז
 * אחורה, החתימה החדשה עדיין גדולה מהקודמת — כתיבה מקומית חדשה לעולם לא
 * "מבוגרת" ממה שהיה לפניה.
 *
 * יצירה ראשונה של מפתח במכשיר (created) או השלמת ברירת-מחדל (asDefault)
 * מסומנות בדגל def, ולא בזמן מזויף: מסכים רבים כותבים ערך-ברירת-מחדל (רשימה
 * ריקה) כשהמפתח חסר — למשל פתיחת טיול במכשיר ב' לפני שהמשיכה מהענן הגיעה.
 * ערך כזה לעולם לא דורס ערך אמיתי בענן, אבל כשאין גרסה בענן הוא נדחף בזמן
 * אמיתי (באג קודם: זמן 1 גרם לכתיבה ראשונה אמיתית להפסיד בתיקו). הדגל יורד
 * בעריכה האמיתית הבאה. רשומות שנוצרו כברירת-מחדל נרשמות בבסיס (dh) כדי
 * שגם אחרי עריכה אחרת במפתח הן לא ינצחו רשומה אמיתית מהענן.
 */
export function stampLocalChange(key: string, deleted: boolean, now: number = Date.now(), options: StampOptions = {}): void {
  if (!isSyncableKey(key)) return;
  const store = storage();
  if (!store) return;
  const meta = readSyncMeta(store);
  const prevEntry = meta[key];
  const prev = prevEntry?.t ?? 0;
  const t = now > prev ? now : prev + 1;
  const keepDefault = Boolean(options.asDefault && (!prevEntry || prevEntry.def || prevEntry.d));
  const isDefault = !deleted && (Boolean(options.created) || keepDefault);
  meta[key] = deleted ? { t, d: true } : isDefault ? { t, def: true } : { t };
  writeSyncMeta(meta, store);
  if (!deleted && (options.created || options.asDefault) && options.value !== undefined) {
    recordDefaultRecords(key, options.value, options.created ? undefined : options.prevValue, store);
  }
  for (const listener of listeners) {
    try {
      listener(key);
    } catch (err) {
      console.error("onLocalWrite listener failed:", err);
    }
  }
}
