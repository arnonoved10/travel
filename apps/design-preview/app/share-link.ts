// שיתוף עם נפילה-חיננית: navigator.share → העתקה ללוח → הצגת הטקסט עצמו.
// לפני כן כפתורי "שיתוף" (סקירת טיול, פרטי מקום) זרקו unhandled rejection
// כשהרשאת-הלוח נדחתה, בלי שום משוב למשתמש.
//
// משתפים *טקסט* ולא קישור לאפליקציה: הנתונים נשמרים מקומית במכשיר בלבד
// (localStorage), כך שמי שמקבל קישור כזה רואה "לא נמצא". עד שיהיה שיתוף
// בענן — סיכום טקסטואלי שימושי (ר' buildTripShareText / buildPlaceShareText).

export type ShareOutcome = "shared" | "cancelled" | "copied" | "failed";

export interface ShareInput {
  title: string;
  text: string;
}

type NavigatorLike = Pick<Navigator, "share" | "clipboard"> | undefined;

function isAbortError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
}

/** לעולם לא זורק. "cancelled" = המשתמש סגר את חלון-השיתוף (AbortError) — לא
 * מציגים שגיאה. שגיאת-share אחרת (NotAllowedError וכו') נופלת להעתקה. */
export async function shareOrCopy(data: ShareInput, nav: NavigatorLike = typeof navigator !== "undefined" ? navigator : undefined): Promise<ShareOutcome> {
  if (nav && typeof nav.share === "function") {
    try {
      await nav.share({ title: data.title, text: data.text });
      return "shared";
    } catch (err) {
      if (isAbortError(err)) return "cancelled";
    }
  }
  try {
    if (!nav?.clipboard) return "failed";
    await nav.clipboard.writeText(data.text);
    return "copied";
  } catch {
    return "failed";
  }
}

// תאריכים הם "YYYY-MM-DD" — מפרקים ידנית (בלי Date) כדי שלא יזוזו יום לפי אזור-הזמן.
function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
}
function fmtRange(start: string, end: string): string {
  if (!start) return "";
  return end && end !== start ? `${fmtDate(start)} – ${fmtDate(end)}` : fmtDate(start);
}

export interface ShareStop {
  city: string;
  startDate: string;
  endDate: string;
  hotel?: string;
  countryCode?: string;
  lat?: number;
  lon?: number;
}

export function osmLink(stop: Pick<ShareStop, "city" | "lat" | "lon">, countryName?: string): string {
  if (stop.lat != null && stop.lon != null) return `https://www.openstreetmap.org/?mlat=${stop.lat}&mlon=${stop.lon}#map=13/${stop.lat}/${stop.lon}`;
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(countryName ? `${stop.city}, ${countryName}` : stop.city)}`;
}

/** סיכום טיול לשיתוף: שם, תאריכים, יעדים, ותחנות לפי סדר התאריכים. */
export function buildTripShareText(trip: { name: string; startDate: string; endDate: string }, stops: ShareStop[]): string {
  const sorted = [...stops].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const lines = [`הטיול שלי: ${trip.name}`];
  const dates = fmtRange(trip.startDate, trip.endDate);
  if (dates) lines.push(dates);
  const destinations = Array.from(new Set(sorted.map((s) => s.city)));
  if (destinations.length) lines.push(`יעדים: ${destinations.join(", ")}`);
  if (sorted.length) {
    lines.push("", "המסלול:");
    for (const s of sorted) lines.push(`• ${fmtRange(s.startDate, s.endDate)} — ${s.city}${s.hotel ? ` (מלון: ${s.hotel})` : ""}`);
  }
  return lines.join("\n");
}

/** סיכום תחנה לשיתוף: עיר, מדינה, תאריכים, מלון וקישור OpenStreetMap. */
export function buildPlaceShareText(stop: ShareStop, countryName: string): string {
  const lines = [`${stop.city}, ${countryName}`];
  const dates = fmtRange(stop.startDate, stop.endDate);
  if (dates) lines.push(`תאריכים: ${dates}`);
  if (stop.hotel) lines.push(`מלון: ${stop.hotel}`);
  lines.push(`במפה: ${osmLink(stop, countryName)}`);
  return lines.join("\n");
}
