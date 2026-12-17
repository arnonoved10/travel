/**
 * חישובי-מרחק/זמן למסך המפה בלבד — קובץ עצמאי בתוך תיקיית המפה, לא נוגע
 * ב-trip-content.ts המשותף. מרחק אמיתי (Haversine, מקואורדינטות אמיתיות),
 * לא מרחק-נסיעה בפועל — אין באפליקציה הזו מנוע-ניתוב מחובר (Overpass/
 * Nominatim לא נותנים את זה, ואף שירות-ניתוב לא חובר בכוונה, בדיוק אותה
 * החלטה כמו סטטוס-הטיסות וכמו optimizeActivityOrder ב-trip-content.ts).
 * לכן זמן-הנסיעה כאן הוא **הערכה** לפי מהירות-ממוצעת קבועה, לא נתון-
 * תנועה/ניתוב אמיתי — כל תצוגה שלו חייבת לתייג אותו כמשוער, לא כאילו הוא
 * אמיתי (לפי דרישה מפורשת).
 */

export interface LatLon {
  lat: number;
  lon: number;
}

export function haversineKm(a: LatLon, b: LatLon): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** סך-מרחק אווירי (קו-ישר) על פני רצף-נקודות שלם — סוכם מקטע-מקטע. */
export function totalRouteKm(points: LatLon[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += haversineKm(points[i - 1]!, points[i]!);
  return sum;
}

// מהירות-ממוצעת הנחתית להערכת-זמן-נסיעה בין-עירונית — לא נתון אמיתי,
// שמרני-סביר לצורך סדר-גודל בלבד (לא לוקח בחשבון עומסים/עצירות/סוג-כביש).
const ASSUMED_AVG_SPEED_KMH = 55;

/** דקות-נסיעה משוערות למרחק-קו-ישר נתון — ראו אזהרה בראש הקובץ: לא זמן-
 * ניתוב אמיתי, קירוב-גס בלבד. */
export function estimatedMinutesForKm(km: number): number {
  return Math.round((km / ASSUMED_AVG_SPEED_KMH) * 60);
}

/** יחידות זמן בעברית תקינה: "שעה"/"שעתיים" ולא "1 שעות"/"2 שעות". */
export function hebrewMinutes(m: number): string {
  return m === 1 ? "דקה" : `${m} דקות`;
}
export function hebrewHours(h: number): string {
  return h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
}
export function hebrewDays(d: number): string {
  return d === 1 ? "יום" : d === 2 ? "יומיים" : `${d} ימים`;
}

export function formatKm(km: number): string {
  // מעגלים קודם למטרים: 0.9996 ק"מ הוא 1000 מ' = 1 ק"מ, לא "1000 מ'".
  const meters = Math.round(km * 1000);
  if (meters < 1000) return `${meters} מ'`;
  return `${km.toLocaleString("he-IL", { maximumFractionDigits: km < 10 ? 1 : 0 })} ק"מ`;
}

export function formatMinutes(totalMinutes: number): string {
  if (totalMinutes < 1) return "פחות מדקה";
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return hebrewMinutes(m);
  if (m === 0) return hebrewHours(h);
  return `${hebrewHours(h)} ו-${hebrewMinutes(m)}`;
}
