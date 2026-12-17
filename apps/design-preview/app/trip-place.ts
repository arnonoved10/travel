import type { TripStop } from "./trip-content";

/** המקום "הנוכחי" של הטיול לצורכי דף-הבית (מזג-אוויר, שעון-עולם, דגל). */
export interface TripPlace {
  /** שם העיר מהתחנה, או null כשאין תחנות (ואז מציגים את שם המדינה). */
  city: string | null;
  countryCode: string;
  lat?: number;
  lon?: number;
}

/**
 * בוחרת את התחנה הרלוונטית להיום: התחנה שהיום בטווח שלה (ביום-מעבר, שבו
 * תחנה אחת מסתיימת והבאה מתחילה, הבאה גוברת — לשם נוסעים); לפני הטיול —
 * הראשונה; אחרי הטיול — האחרונה; ביום-מעבר בין תחנות — הבאה בתור. בלי
 * תחנות בכלל — מדינת-הטיול בלבד (בלי עיר וקואורדינטות).
 */
export function tripPlaceFor(trip: { countryCode: string }, stops: TripStop[], todayISO: string): TripPlace {
  const sorted = [...stops].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (sorted.length === 0) return { city: null, countryCode: trip.countryCode };
  const stop =
    // האחרונה (לפי startDate) מבין התחנות שהיום בטווח שלהן = התחנה הבאה ביום-מעבר.
    [...sorted].reverse().find((s) => todayISO >= s.startDate && todayISO <= s.endDate) ??
    sorted.find((s) => s.startDate > todayISO) ??
    sorted[sorted.length - 1]!;
  return {
    city: stop.city || null,
    countryCode: stop.countryCode || trip.countryCode,
    ...(stop.lat != null && stop.lon != null ? { lat: stop.lat, lon: stop.lon } : {}),
  };
}
