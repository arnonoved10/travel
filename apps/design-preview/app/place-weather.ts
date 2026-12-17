import { geocodeQueryAction } from "./actions";
import { COUNTRY_BY_CODE } from "./country-currency-data";
import type { TripPlace } from "./trip-place";

/**
 * קואורדינטות למקום של טיול: של התחנה עצמה כשאותרו, אחרת גיאוקודינג של
 * העיר (או של המדינה כשאין עיר). null = לא ניתן לאתר — אז לא מציגים
 * מזג-אוויר בכלל, ולעולם לא נופלים לעיר אחרת.
 */
export async function resolvePlaceCoords(place: TripPlace): Promise<{ lat: number; lng: number } | null> {
  if (place.lat != null && place.lon != null) return { lat: place.lat, lng: place.lon };
  const query = place.city ?? COUNTRY_BY_CODE[place.countryCode]?.nameEn ?? place.countryCode;
  if (!query) return null;
  const hit = await geocodeQueryAction(query, place.countryCode).catch(() => null);
  return hit ? { lat: hit.lat, lng: hit.lon } : null;
}

/** שם תצוגה: "עיר, מדינה" / "מדינה". */
export function placeDisplayName(place: TripPlace): string {
  const country = COUNTRY_BY_CODE[place.countryCode]?.nameHe ?? place.countryCode;
  return place.city ? `${place.city}, ${country}` : country;
}

/** כמה ניסיונות עם השהיה עולה (הגבלת-קצב אצל הספק החינמי). */
export async function fetchWithRetries<T>(fn: () => Promise<T | null>, delaysMs: number[] = [1000, 2000]): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fn();
      if (res) return res;
    } catch {
      // ממשיכים לניסיון הבא
    }
    if (attempt >= delaysMs.length) return null;
    await new Promise((r) => setTimeout(r, delaysMs[attempt]));
  }
}
