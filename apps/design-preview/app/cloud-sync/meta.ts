import { isSyncableKey, SYNC_META_KEY } from "./keys";

/**
 * זמני-שינוי מקומיים לכל מפתח מסונכרן — הבסיס ל-last-write-wins (merge.ts).
 * נשמר כמפתח localStorage אחד (SYNC_META_KEY, לא מסונכרן בעצמו). נקרא
 * ונכתב מחדש בכל חתימה — בלי מטמון בזיכרון בכוונה, כדי ששתי לשוניות פתוחות
 * לא ידרסו זו לזו חתימות עם עותק ישן. המפה קטנה (שורה לכל מפתח), והחתימה
 * קורית רק כשהערך באמת השתנה (ר' saveJSON), כך שזה זול.
 *
 * t = זמן epoch במילישניות; d = נמחק (tombstone), כדי שמחיקה תסונכרן כמו
 * כתיבה ולא "תחזור" מהענן.
 */
export interface SyncMetaEntry {
  t: number;
  d?: true;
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
      out[key] = (entry as { d?: unknown }).d ? { t, d: true } : { t };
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

type LocalWriteListener = (key: string) => void;
const listeners = new Set<LocalWriteListener>();

/** מאזין לכל שינוי מקומי במפתח מסונכרן (לדחיפה אוטומטית מושהית). */
export function onLocalWrite(listener: LocalWriteListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * חותם שינוי מקומי (כתיבה או מחיקה) במפתח. מונוטוני: אם שעון המכשיר זז
 * אחורה, החתימה החדשה עדיין גדולה מהקודמת — כתיבה מקומית חדשה לעולם לא
 * "מבוגרת" ממה שהיה לפניה.
 */
export function stampLocalChange(key: string, deleted: boolean, now: number = Date.now(), options: { created?: boolean } = {}): void {
  if (!isSyncableKey(key)) return;
  const store = storage();
  if (!store) return;
  const meta = readSyncMeta(store);
  const prev = meta[key]?.t ?? 0;
  // יצירה ראשונה של מפתח במכשיר (לא היה קיים) מקבלת זמן "זמני" נמוך במקום
  // "עכשיו": מסכים רבים כותבים ערך-ברירת-מחדל (רשימה ריקה) כשהמפתח חסר — למשל
  // פתיחת טיול במכשיר ב' לפני שהמשיכה מהענן הגיעה. זמן "עכשיו" היה גורם
  // לברירת-המחדל הריקה לדרוס בענן נתונים אמיתיים ממכשיר א'. מפתח חדש באמת
  // (שאין לו גרסה בענן) נדחף בכל מקרה; העריכה הבאה כבר מקבלת זמן אמיתי.
  const t = options.created ? prev + 1 : now > prev ? now : prev + 1;
  meta[key] = deleted ? { t, d: true } : { t };
  writeSyncMeta(meta, store);
  for (const listener of listeners) {
    try {
      listener(key);
    } catch (err) {
      console.error("onLocalWrite listener failed:", err);
    }
  }
}
