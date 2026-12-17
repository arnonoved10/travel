import { createSupabaseServerClient } from "./supabase/server";
import { readSupabasePublishableKey, readSupabaseUrl } from "./supabase/env";

/**
 * האם מותר לעקוף את בדיקת ההתחברות. רק בפיתוח מקומי בלי משתני Supabase —
 * אף פעם לא כשהקוד רץ על Vercel (production או preview), גם אם משתנה
 * נמחק בטעות שם. שם ההתנהגות הנכונה היא לחסום, לא לפתוח הכל.
 */
export function isLocalDevWithoutAuth(): boolean {
  const hasSupabase = Boolean(readSupabaseUrl() && readSupabasePublishableKey());
  return !hasSupabase && !process.env.VERCEL;
}

/**
 * בדיקת הרשאה בתוך server action / route handler — שכבת הגנה שנייה מעבר
 * ל-proxy.ts, כדי שפעולת שרת לא תהיה שירות פתוח גם אם ה-proxy ידולג.
 * מחזיר את מזהה המשתמש המחובר, "local-dev" בפיתוח מקומי בלי Supabase,
 * או null אם אין משתמש מחובר (והקורא צריך לסרב).
 */
export async function getAuthorizedUserId(): Promise<string | null> {
  if (isLocalDevWithoutAuth()) return "local-dev";
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

const rateBuckets = new Map<string, number[]>();

/**
 * הגבלת קצב פשוטה בזיכרון השרת (חלון נע). על Vercel כל מופע שרת מחזיק
 * מונה משלו, כך שזו הגבלה "רכה" — מספיקה כדי לעצור לולאה או שימוש לרעה
 * ממשתמש בודד, לא תחליף ל-rate limit מבוזר.
 */
export function isRateLimited(key: string, maxCalls: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= maxCalls) {
    rateBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  return false;
}
