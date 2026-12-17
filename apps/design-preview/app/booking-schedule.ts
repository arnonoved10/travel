import { COLOR } from "./design-system";
import { hebrewDays, hebrewHours, hebrewMinutes } from "./map/geo-utils";
import type { Booking, VehicleType } from "./bookings-data";

/**
 * עזרי-תזמון משותפים למסכי "טיסות"/"הסעה ותחבורה"/"השכרת רכב" — העתק של
 * הלוגיקה שכבר משמשת את כרטיסי "ההסעה שלי"/"הטיסות שלי" בדף הבית
 * (mobile-home-mock.tsx: dayCountdownLabel/combineDateTime/realCountdown/
 * pickLeg), כדי שהספירה-לאחור תהיה זהה בכל מקום. אין כאן נתוני-דמו — רק
 * חישובים על הזמנות אמיתיות מ-bookings-data.
 */

export const VEHICLE_LABEL: Record<VehicleType, string> = { taxi: "מונית", van: "ואן", suv: "רכב גדול", premium: "פרימיום" };

export const BOOKING_STATUS_BADGE: Record<Booking["status"], { tone: "success" | "warning" | "danger"; label: string }> = {
  confirmed: { tone: "success", label: "מאושר" },
  pending: { tone: "warning", label: "ממתין" },
  cancelled: { tone: "danger", label: "בוטל" },
};

/** תאריך+שעה מקומיים (checkIn + pickupTime/departTime) — null כשלא הוזנה שעה. */
export function combineDateTime(dateStr: string, time?: string): string | null {
  return time ? `${dateStr}T${time}:00` : null;
}

export function dayCountdownLabel(dateStr: string, todayStr: string): string {
  const daysUntil = Math.round((new Date(dateStr).getTime() - new Date(todayStr).getTime()) / 86400000);
  return daysUntil <= 0 ? "היום" : daysUntil === 1 ? "מחר" : `בעוד ${hebrewDays(daysUntil)}`;
}

function formatMinutesLabel(m: number) {
  const v = Math.max(0, Math.round(m));
  if (v < 60) return hebrewMinutes(v);
  const h = Math.floor(v / 60);
  const mm = v % 60;
  if (h >= 48) return hebrewDays(Math.floor(h / 24));
  return mm > 0 ? `${hebrewHours(h)} ו-${hebrewMinutes(mm)}` : hebrewHours(h);
}

/** ספירה-לאחור אמיתית: מונה דקות/שעות כשיש שעה, ספירה ברמת-יום כשאין. */
export function realCountdown(scheduledAt: string | null, fallbackLabel: string, nowDate: Date): { text: string; color: string } {
  if (!scheduledAt) return { text: fallbackLabel, color: COLOR.success };
  const minutesLeft = Math.round((new Date(scheduledAt).getTime() - nowDate.getTime()) / 60000);
  if (minutesLeft <= 0) return { text: "החל", color: COLOR.textSecondary };
  const color = minutesLeft < 15 ? COLOR.danger : minutesLeft < 60 ? COLOR.warning : COLOR.success;
  return { text: `בעוד ${formatMinutesLabel(minutesLeft)}`, color };
}

/** "עבר" — לפי שעה מדויקת אם הוזנה, אחרת לפי תאריך (היום עדיין לא עבר). */
export function isPastMoment(dateStr: string, time: string | undefined, nowDate: Date, todayStr: string): boolean {
  const at = combineDateTime(dateStr, time);
  if (at) return new Date(at).getTime() < nowDate.getTime();
  return dateStr < todayStr;
}

export interface TransportLeg {
  leg: "outbound" | "return";
  date: string;
  time?: string;
}

/** הרגליים של הסעה (הלוך, ואם הלוך-חזור — גם חזור). */
export function transportLegs(b: Booking): TransportLeg[] {
  const legs: TransportLeg[] = [{ leg: "outbound", date: b.checkIn, time: b.pickupTime }];
  if (b.isRoundTrip && b.checkOut) legs.push({ leg: "return", date: b.checkOut, time: b.returnPickupTime });
  return legs;
}

/** הרגל-הבאה-בזמן שעוד לא עברה, או null אם כולן עברו. */
export function nextTransportLeg(b: Booking, nowDate: Date, todayStr: string): TransportLeg | null {
  return transportLegs(b).find((l) => !isPastMoment(l.date, l.time, nowDate, todayStr)) ?? null;
}

export function fmtDate(iso: string) {
  // timeZone UTC: "YYYY-MM-DD" מתפרש כחצות UTC, ובלי זה מערבית ל-UTC מוצג היום הקודם.
  return new Date(iso).toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
}
