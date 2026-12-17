/**
 * אזור-זמן (IANA) לפי מדינת-יעד — לשעון-העולם בדף הבית. מכסה את המדינות
 * שבטבלת מספרי-החירום (app/emergency-numbers.ts), שהן יעדי-הטיול הנפוצים.
 *
 * מקור-האמת המועדף הוא אזור-הזמן ש-Open-Meteo מחזיר לקואורדינטות התחנה
 * (ר' resolveTripTimeZone למטה) — הטבלה כאן היא גיבוי בלבד, כשמזג-האוויר
 * לא זמין. קירוב קו-האורך שגוי במקרים מוכרים (אורלנדו/אטלנטה/דטרויט יוצאים
 * שיקגו, פיניקס יוצא לוס-אנג'לס שבה יש שעון-קיץ), ולכן לא משתמשים בו כשיש
 * אזור-זמן אמיתי.
 *
 * מדינות עם כמה אזורי-זמן: רשימת אזורים מייצגים עם קו-אורך של עיר מרכזית
 * בכל אחד. כשידוע קו-האורך של התחנה (TripStop.lon) בוחרים את האזור שהעיר
 * המייצגת שלו הכי קרובה בקו-אורך — קירוב פשוט ומכוון (לא גבולות-אזורים
 * אמיתיים: למשל קווינסלנד מול ניו-סאות'-ויילס עלול לצאת לא מדויק). בלי
 * קו-אורך — האזור הראשון ברשימה (של הבירה / העיר המרכזית).
 */

type ZoneCandidate = { tz: string; lon: number };

const SINGLE: Record<string, string> = {
  AT: "Europe/Vienna", BE: "Europe/Brussels", BG: "Europe/Sofia", HR: "Europe/Zagreb", CY: "Asia/Nicosia",
  CZ: "Europe/Prague", DK: "Europe/Copenhagen", EE: "Europe/Tallinn", FI: "Europe/Helsinki", FR: "Europe/Paris",
  DE: "Europe/Berlin", GR: "Europe/Athens", HU: "Europe/Budapest", IE: "Europe/Dublin", IT: "Europe/Rome",
  LT: "Europe/Vilnius", LU: "Europe/Luxembourg", MT: "Europe/Malta", NL: "Europe/Amsterdam", PL: "Europe/Warsaw",
  RO: "Europe/Bucharest", SK: "Europe/Bratislava", SI: "Europe/Ljubljana", SE: "Europe/Stockholm",
  IS: "Atlantic/Reykjavik", NO: "Europe/Oslo", CH: "Europe/Zurich", GB: "Europe/London", ME: "Europe/Podgorica",
  AL: "Europe/Tirane", RS: "Europe/Belgrade", TR: "Europe/Istanbul", GE: "Asia/Tbilisi", IL: "Asia/Jerusalem",
  AE: "Asia/Dubai", JO: "Asia/Amman", EG: "Africa/Cairo", MA: "Africa/Casablanca", ZA: "Africa/Johannesburg",
  JP: "Asia/Tokyo", KR: "Asia/Seoul", CN: "Asia/Shanghai", HK: "Asia/Hong_Kong", TW: "Asia/Taipei",
  TH: "Asia/Bangkok", VN: "Asia/Ho_Chi_Minh", SG: "Asia/Singapore", MY: "Asia/Kuala_Lumpur", PH: "Asia/Manila",
  IN: "Asia/Kolkata", LK: "Asia/Colombo", NZ: "Pacific/Auckland", CR: "America/Costa_Rica",
  DO: "America/Santo_Domingo", CO: "America/Bogota", AR: "America/Argentina/Buenos_Aires", CL: "America/Santiago",
  PE: "America/Lima",
};

const MULTI: Record<string, ZoneCandidate[]> = {
  PT: [{ tz: "Europe/Lisbon", lon: -9.1 }, { tz: "Atlantic/Azores", lon: -25.7 }],
  ES: [{ tz: "Europe/Madrid", lon: -3.7 }, { tz: "Atlantic/Canary", lon: -15.4 }],
  ID: [{ tz: "Asia/Jakarta", lon: 106.8 }, { tz: "Asia/Makassar", lon: 119.4 }, { tz: "Asia/Jayapura", lon: 140.7 }],
  AU: [
    { tz: "Australia/Sydney", lon: 151.2 },
    { tz: "Australia/Brisbane", lon: 153.0 },
    { tz: "Australia/Melbourne", lon: 145.0 },
    { tz: "Australia/Adelaide", lon: 138.6 },
    { tz: "Australia/Darwin", lon: 130.8 },
    { tz: "Australia/Perth", lon: 115.9 },
  ],
  US: [
    { tz: "America/New_York", lon: -74.0 },
    { tz: "America/Chicago", lon: -87.6 },
    { tz: "America/Denver", lon: -105.0 },
    { tz: "America/Los_Angeles", lon: -118.2 },
    { tz: "America/Anchorage", lon: -149.9 },
    { tz: "Pacific/Honolulu", lon: -157.8 },
  ],
  CA: [
    { tz: "America/Toronto", lon: -79.4 },
    { tz: "America/Halifax", lon: -63.6 },
    { tz: "America/Winnipeg", lon: -97.1 },
    { tz: "America/Edmonton", lon: -113.5 },
    { tz: "America/Vancouver", lon: -123.1 },
  ],
  MX: [{ tz: "America/Mexico_City", lon: -99.1 }, { tz: "America/Cancun", lon: -86.8 }, { tz: "America/Tijuana", lon: -117.0 }],
  BR: [{ tz: "America/Sao_Paulo", lon: -46.6 }, { tz: "America/Manaus", lon: -60.0 }],
};

/** אזור-הזמן של המדינה (ושל התחנה, כשידוע קו-האורך), או null למדינה שאינה בטבלה. */
export function timeZoneForCountry(countryCode: string | null | undefined, lon?: number | null): string | null {
  if (!countryCode) return null;
  const code = countryCode.toUpperCase();
  const single = SINGLE[code];
  if (single) return single;
  const candidates = MULTI[code];
  if (!candidates) return null;
  if (lon == null || !Number.isFinite(lon)) return candidates[0]!.tz;
  let best = candidates[0]!;
  for (const c of candidates) if (Math.abs(c.lon - lon) < Math.abs(best.lon - lon)) best = c;
  return best.tz;
}

/** האם המחרוזת היא אזור-זמן IANA שהדפדפן/Node מכירים. */
export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * אזור-הזמן לשעון-העולם: קודם זה ש-Open-Meteo החזיר לנקודה עצמה (מדויק,
 * כולל אריזונה/פלורידה וכו'), ורק אם אין — הטבלה לפי מדינה/קו-אורך.
 */
export function resolveTripTimeZone(providerTimeZone: string | null | undefined, countryCode: string | null | undefined, lon?: number | null): string | null {
  if (isValidTimeZone(providerTimeZone) && providerTimeZone !== "GMT" && providerTimeZone !== "UTC") return providerTimeZone;
  return timeZoneForCountry(countryCode, lon);
}
