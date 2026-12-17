import type { DemoWeatherResult } from "./actions";

/**
 * שולפת מזג-אוויר אמיתי דרך /api/weather (Route Handler רגיל) — לא server
 * action. ראו ההערה המפורטת ב-app/actions.ts: אותה קריאה בדיוק נכשלה
 * לעיתים קרובות (מוחזר null בלי חריגה) כשנקראה כ-server action מרכיב-
 * לקוח על production, אך הצליחה תמיד כ-Route Handler רגיל שנקרא ב-fetch
 * ישיר. כל שלושת מסכי מזג-האוויר (דף-הבית/יומן/מזג-אוויר) קוראים לכאן,
 * לא ל-actions.ts.
 */
export async function fetchWeather(location?: { lat: number; lng: number }): Promise<DemoWeatherResult | null> {
  // בלי מיקום אין מזג-אוויר — לעולם לא נתון של עיר אחרת.
  if (!location) return null;
  try {
    const res = await fetch(`/api/weather?lat=${location.lat}&lng=${location.lng}`);
    if (!res.ok) return null;
    return (await res.json()) as DemoWeatherResult | null;
  } catch {
    return null;
  }
}

/**
 * שעה מקומית ביעד מתוך זמן של Open-Meteo ("YYYY-MM-DDTHH:mm…", עם או בלי
 * היסט). לא דרך new Date — זה היה ממיר לשעון המכשיר (ישראל) ומציג שעה
 * שגויה ביעד באזור-זמן אחר.
 */
export function destinationTime(iso: string): string {
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  return m ? `${m[1]}:${m[2]}` : "—";
}

/** רק השעה ("14") — לרצועת התחזית השעתית. */
export function destinationHour(iso: string): string {
  return destinationTime(iso).slice(0, 2);
}
