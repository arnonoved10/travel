/**
 * הגבלת קצב פשוטה בזיכרון השרת (חלון נע). על Vercel כל מופע שרת מחזיק
 * מונה משלו, כך שזו הגבלה "רכה" — מספיקה כדי לעצור לולאה או שימוש לרעה
 * ממשתמש בודד, לא תחליף ל-rate limit מבוזר (ההחלטה על ספק מבוזר — Vercel
 * WAF / Upstash — נדחתה לבעל האפליקציה; ר' docs/review-2026-12/security.md, M1).
 *
 * קובץ טהור (בלי Supabase/Next) כדי שאפשר יהיה לבדוק אותו ביחידה.
 */

interface Bucket {
  hits: number[];
  windowMs: number;
}

const buckets = new Map<string, Bucket>();

/** תקרה למספר המפתחות בזיכרון — המונה עצמו לא יכול לגדול בלי גבול. */
const MAX_KEYS = 10_000;

function sweep(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.hits.every((t) => now - t >= bucket.windowMs)) buckets.delete(key);
  }
  // עדיין מעל התקרה (הרבה משתמשים פעילים בו-זמנית): מוותרים על הישנים ביותר.
  for (const key of buckets.keys()) {
    if (buckets.size <= MAX_KEYS) break;
    buckets.delete(key);
  }
}

/** true = חרג מהמגבלה (והקריאה הנוכחית לא נספרת). */
export function isRateLimited(key: string, maxCalls: number, windowMs: number, now: number = Date.now()): boolean {
  if (buckets.size >= MAX_KEYS && !buckets.has(key)) sweep(now);
  const recent = (buckets.get(key)?.hits ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= maxCalls) {
    buckets.set(key, { hits: recent, windowMs });
    return true;
  }
  recent.push(now);
  buckets.set(key, { hits: recent, windowMs });
  return false;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * מגבלות לכל משתמש, לכל סוג שירות חיצוני. נדיבות לשימוש רגיל (מסך מפה
 * עם הרבה תחנות, הקלדה בחיפוש עם השהיה), אבל עוצרות סקריפט שרץ בלולאה.
 */
export const RATE_LIMITS = {
  weather: { maxCalls: 60, windowMs: MINUTE },
  /** Nominatim + גיבוי Open-Meteo — חיפוש וגם reverse. */
  geocode: { maxCalls: 60, windowMs: MINUTE },
  overpass: { maxCalls: 20, windowMs: MINUTE },
  currency: { maxCalls: 30, windowMs: MINUTE },
  ocrHourly: { maxCalls: 30, windowMs: HOUR },
  ocrDaily: { maxCalls: 50, windowMs: DAY },
} as const;

export type RateLimitKind = keyof typeof RATE_LIMITS;

export function isUserRateLimited(kind: RateLimitKind, userId: string, now: number = Date.now()): boolean {
  const { maxCalls, windowMs } = RATE_LIMITS[kind];
  return isRateLimited(`${kind}:${userId}`, maxCalls, windowMs, now);
}

/** לבדיקות בלבד. */
export function resetRateLimitsForTests(): void {
  buckets.clear();
}

/** לבדיקות בלבד. */
export function rateLimitKeyCountForTests(): number {
  return buckets.size;
}
