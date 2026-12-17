/**
 * אילו מפתחות localStorage מסתנכרנים לענן ואילו נשארים במכשיר בלבד.
 *
 * כלל-הבסיס: רק מפתחות שמתחילים ב-"design-preview-" נחשבים בכלל (כך שעוגיות/
 * טוקנים של Supabase עצמו — "sb-..." — ושום דבר אחר בדפדפן לעולם לא עולים).
 * מתוכם, כל מפתח מסתנכרן — כולל הגרסאות התלויות-טיול "<base>::trip-<id>" —
 * חוץ מהרשימה המפורשת למטה. מפתח-בסיס ברשימה חוסם גם את כל הגרסאות התלויות-
 * טיול שלו.
 *
 * קובץ בלי שום import בכוונה: wallet-data.ts (נתיב-הכתיבה המרכזי) מייבא מכאן
 * דרך meta.ts, ו-import בחזרה ל-wallet-data/trips-data היה יוצר מעגל.
 */

export const SYNC_KEY_PREFIX = "design-preview-";

/** זמני-שינוי מקומיים לכל מפתח (ר' meta.ts). */
export const SYNC_META_KEY = "design-preview-sync-meta-v1";
/** מצב-הסנכרון של המכשיר: איזה משתמש סונכרן ומתי (ר' engine.ts). */
export const SYNC_STATE_KEY = "design-preview-sync-state-v1";
/** "הבסיס" למיזוג תלת-כיווני: hash לכל רשומה כפי שסונכרנה לאחרונה (ר' merge.ts). */
export const SYNC_BASE_KEY = "design-preview-sync-base-v1";
/** טיולים שנמחקו וקישורי השיתוף שלהם עוד לא בוטלו בענן (ר' cloud-sync-runner.tsx). */
export const SHARE_REVOKE_QUEUE_KEY = "design-preview-share-revoke-queue-v1";

/** מפתחות שנשארים במכשיר בלבד — עם הסיבה לכל אחד. */
export const DEVICE_ONLY_KEYS: readonly { key: string; reason: string }[] = [
  { key: SYNC_META_KEY, reason: "מטא-הסנכרון עצמו (זמני-שינוי של המכשיר הזה) — סנכרון שלו היה מעגלי" },
  { key: SYNC_BASE_KEY, reason: "הבסיס למיזוג של המכשיר הזה (מה הוא ראה בסנכרון האחרון) — שונה בכל מכשיר" },
  { key: SHARE_REVOKE_QUEUE_KEY, reason: "תור ביטול קישורי-שיתוף של טיולים שנמחקו במכשיר הזה — פעולה ממתינה מקומית" },
  { key: SYNC_STATE_KEY, reason: "איזה משתמש סונכרן במכשיר הזה ומתי — מידע של המכשיר בלבד" },
  { key: "design-preview-wallet-geo-country-v1", reason: "מדינה שזוהתה ממיקום ה-GPS של המכשיר הזה — במכשיר אחר המיקום שונה" },
  { key: "design-preview-trip-scope-migrated-v1", reason: "סמן מיגרציה חד-פעמית שרצה על הנתונים של המכשיר הזה; סנכרון שלו היה מונע מיגרציה במכשיר אחר" },
  { key: "design-preview-image-migration-v1", reason: "סמן מיגרציית תמונות ל-IndexedDB של המכשיר הזה — התמונות עצמן לא בענן" },
  { key: "design-preview-wallet-receipts-v2", reason: "תמונות קבלות (base64 ישן / מפה ריקה אחרי המיגרציה) — תמונות נשארות ב-IndexedDB של המכשיר ולא נשלחות כ-JSON" },
  { key: "design-preview-wallet-last-backup-v1", reason: "מתי יוצא קובץ גיבוי מהמכשיר הזה — תזכורת-גיבוי מקומית" },
  { key: "design-preview-recent-searches-v1", reason: "היסטוריית חיפושים — מצב UI של המכשיר, כמו היסטוריה בדפדפן" },
];

/**
 * עותקים ישנים לא-משויכים-לטיול (מלפני המעבר ל"דלי לכל טיול") — המיגרציה
 * החד-פעמית בכל מכשיר מעתיקה אותם לטיול הפעיל *של אותו מכשיר*. סנכרון שלהם
 * היה גורם למכשיר אחר להעתיק נתונים של מכשיר זר לטיול הלא-נכון. רק התאמה
 * מדויקת (בלי "::trip-") — הגרסאות התלויות-טיול כן מסתנכרנות.
 * זהה ל-TRIP_SCOPED_BASE_KEYS (trips-data.ts) פחות מטבע-הבסיס, שמסך ההגדרות
 * כותב גם כמפתח גלובלי (more/page.tsx) — בדיקה ב-tests מוודאת שהרשימות תואמות.
 */
export const LEGACY_UNSCOPED_DEVICE_ONLY_KEYS: readonly string[] = [
  "design-preview-wallet-balances-v2",
  "design-preview-wallet-expenses-v2",
  "design-preview-wallet-cards-v2",
  "design-preview-wallet-additions-v2",
  "design-preview-wallet-conversions-v2",
  "design-preview-wallet-receipts-v2",
  "design-preview-wallet-budget-v1",
  "design-preview-wallet-manual-country-v1",
  "design-preview-wallet-geo-country-v1",
  "design-preview-wallet-deposits-v1",
  "design-preview-wallet-last-backup-v1",
  "design-preview-trip-companions-v1",
  "design-preview-trip-settlements-v1",
  "design-preview-trip-stops-v1",
  "design-preview-trip-activities-v1",
  "design-preview-bookings-v1",
  "design-preview-packing-v1",
  "design-preview-personal-tracker-v1",
];

const DEVICE_ONLY_BASES = new Set(DEVICE_ONLY_KEYS.map((k) => k.key));
const LEGACY_UNSCOPED = new Set(LEGACY_UNSCOPED_DEVICE_ONLY_KEYS);

/** "<base>::trip-<id>" → "<base>"; מפתח רגיל → עצמו. */
export function baseKeyOf(key: string): string {
  const i = key.indexOf("::");
  return i === -1 ? key : key.slice(0, i);
}

/** האם המפתח עולה לענן. זול (Set lookup) — נקרא בכל כתיבה. */
export function isSyncableKey(key: string): boolean {
  if (!key.startsWith(SYNC_KEY_PREFIX)) return false;
  if (DEVICE_ONLY_BASES.has(baseKeyOf(key))) return false;
  if (LEGACY_UNSCOPED.has(key)) return false;
  return true;
}
