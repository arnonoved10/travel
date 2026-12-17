/**
 * תזכורות אמיתיות שנגזרות מנתוני המשתמש (localStorage) — הוצא מ-
 * app/notifications/page.tsx כדי שגם מסך "מרכז ההתראות" וגם חלונית-ההתראות
 * בדף הבית יציגו את אותן תזכורות בדיוק (לא נתוני-דמו). פונקציות טהורות
 * פרט ל-buildReminders/loadDismissedReminders שקוראות מ-localStorage.
 */
import { allTrips, activeTrip, currentScopeTripId, disambiguatedTripName } from "./trips-data";
import { countDatesWithoutActivity, firstDateWithoutActivity } from "./trip-content";
import { loadBookings, FLIGHT_STATUS_LABEL, type Booking } from "./bookings-data";
import { loadJSON, saveJSON, tripScopedKey, formatMoney, today, nowTime, SK, type Deposit } from "./wallet-data";

export const SK_DISMISSED = "design-preview-dismissed-notifications-v1";
const LOOKAHEAD_DAYS = 7;

export type Tone = "danger" | "warning" | "primary";

export interface Reminder {
  /** מזהה דטרמיניסטי שכולל את התאריך — אירוע שהשתנה (תאריך חדש) יופיע שוב גם אם הקודם הוסתר. */
  id: string;
  title: string;
  body: string;
  href: string;
  actionLabel: string;
  tone: Tone;
  date: string;
  time?: string;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysFrom(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

function relativeDay(iso: string, ref: string): string {
  const n = daysFrom(ref, iso);
  if (n === 0) return "היום";
  if (n === 1) return "מחר";
  if (n === -1) return "אתמול";
  if (n > 1) return `בעוד ${n} ימים`;
  return `לפני ${-n} ימים`;
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("he-IL", { timeZone: "UTC", weekday: "short", day: "numeric", month: "numeric" });
}

function when(iso: string, ref: string, time?: string): string {
  return `${relativeDay(iso, ref)} · ${formatDate(iso)}${time ? ` · ${time}` : ""}`;
}

function bookingReminders(bookings: Booking[], ref: string, now: string): Reminder[] {
  const horizon = addDays(ref, LOOKAHEAD_DAYS);
  const inWindow = (date: string | undefined, time?: string): date is string => {
    if (!date || date < ref || date > horizon) return false;
    // אירוע עם שעה שכבר עברה היום — כבר לא רלוונטי כתזכורת.
    return !(date === ref && time && time < now);
  };
  const out: Reminder[] = [];
  for (const b of bookings) {
    if (b.status === "cancelled") continue;
    const href = `/bookings/${b.id}`;
    const pendingNote = b.status === "pending" ? " · ממתינה לאישור" : "";
    if (b.category === "flight" && inWindow(b.checkIn, b.departTime)) {
      const status = b.flightStatus ? ` · ${FLIGHT_STATUS_LABEL[b.flightStatus]}` : "";
      out.push({
        id: `bk-${b.id}-flight-${b.checkIn}`,
        title: `טיסה${b.flightNumber ? ` ${b.flightNumber}` : ""}: ${b.title}`,
        body: `המראה ${when(b.checkIn, ref, b.departTime)}${status}${pendingNote}`,
        href,
        actionLabel: "לפרטי הטיסה",
        tone: b.flightStatus === "cancelled" || b.flightStatus === "delayed" ? "danger" : daysFrom(ref, b.checkIn) <= 1 ? "warning" : "primary",
        date: b.checkIn,
        time: b.departTime,
      });
    }
    if (b.category === "hotel") {
      if (inWindow(b.checkIn)) {
        out.push({ id: `bk-${b.id}-checkin-${b.checkIn}`, title: `צ'ק-אין: ${b.title}`, body: `${when(b.checkIn, ref)}${pendingNote}`, href, actionLabel: "לפרטי ההזמנה", tone: daysFrom(ref, b.checkIn) <= 1 ? "warning" : "primary", date: b.checkIn });
      }
      if (inWindow(b.checkOut)) {
        out.push({ id: `bk-${b.id}-checkout-${b.checkOut}`, title: `צ'ק-אאוט: ${b.title}`, body: when(b.checkOut, ref), href, actionLabel: "לפרטי ההזמנה", tone: daysFrom(ref, b.checkOut) <= 1 ? "warning" : "primary", date: b.checkOut });
      }
    }
    if (b.category === "transport") {
      if (inWindow(b.checkIn, b.pickupTime)) {
        out.push({ id: `bk-${b.id}-pickup-${b.checkIn}`, title: `איסוף: ${b.title}`, body: `${when(b.checkIn, ref, b.pickupTime)}${pendingNote}`, href, actionLabel: "לפרטי ההסעה", tone: daysFrom(ref, b.checkIn) <= 1 ? "warning" : "primary", date: b.checkIn, time: b.pickupTime });
      }
      if (b.isRoundTrip && inWindow(b.checkOut, b.returnPickupTime)) {
        out.push({ id: `bk-${b.id}-return-${b.checkOut}`, title: `איסוף חזור: ${b.title}`, body: when(b.checkOut!, ref, b.returnPickupTime), href, actionLabel: "לפרטי ההסעה", tone: daysFrom(ref, b.checkOut!) <= 1 ? "warning" : "primary", date: b.checkOut!, time: b.returnPickupTime });
      }
    }
  }
  return out;
}

function depositReminders(deposits: Deposit[], ref: string): Reminder[] {
  return deposits
    .filter((d) => d.status === "pending" && !!d.expectedReturnDate && d.expectedReturnDate <= ref)
    .map((d) => ({
      id: `dep-${d.id}-${d.expectedReturnDate}`,
      title: `פיקדון ממתין להחזר: ${d.title}`,
      body: `${formatMoney(d.amount, d.currency)} · היה צפוי לחזור ${d.expectedReturnDate === ref ? "היום" : `ב-${formatDate(d.expectedReturnDate!)}`}${d.expectedReturnTime ? ` בשעה ${d.expectedReturnTime}` : ""}`,
      href: "/wallet/deposits",
      actionLabel: "סמנו כהוחזר",
      tone: (d.expectedReturnDate! < ref ? "danger" : "warning") as Tone,
      date: d.expectedReturnDate!,
      time: d.expectedReturnTime,
    }));
}

function tripReminders(ref: string): Reminder[] {
  const trips = allTrips(ref);
  const horizon = addDays(ref, LOOKAHEAD_DAYS);
  const out: Reminder[] = [];
  for (const t of trips) {
    if (t.status === "upcoming" && t.startDate >= ref && t.startDate <= horizon) {
      const name = disambiguatedTripName(t, trips);
      out.push({
        id: `trip-start-${t.id}-${t.startDate}`,
        title: t.startDate === ref ? `הטיול ל${name} מתחיל היום` : `הטיול ל${name} מתחיל ${relativeDay(t.startDate, ref)}`,
        body: `${formatDate(t.startDate)} – ${formatDate(t.endDate)} · זה הזמן לבדוק הזמנות, מסמכים ורשימת אריזה`,
        href: `/trips/${t.id}`,
        actionLabel: "לסקירת הטיול",
        tone: daysFrom(ref, t.startDate) <= 1 ? "warning" : "primary",
        date: t.startDate,
      });
    }
  }
  const active = activeTrip();
  if (active && active.endDate >= ref) {
    const from = active.startDate > ref ? active.startDate : ref;
    const first = firstDateWithoutActivity(active.id, from, active.endDate);
    if (first) {
      const count = countDatesWithoutActivity(active.id, from, active.endDate);
      out.push({
        id: `empty-days-${active.id}-${first}`,
        title: count === 1 ? "יום אחד בטיול בלי פעילות מתוכננת" : `${count} ימים בטיול בלי פעילות מתוכננת`,
        body: `הראשון שבהם: ${relativeDay(first, ref)} · ${formatDate(first)}`,
        href: `/trips/${active.id}/plan?day=${first}`,
        actionLabel: "לתכנון היום",
        tone: "primary",
        date: first,
      });
    }
  }
  return out;
}

export function buildReminders(): Reminder[] {
  const ref = today();
  const scopeTripId = currentScopeTripId();
  const deposits = loadJSON<Deposit[]>(tripScopedKey(SK.deposits, scopeTripId), []);
  const all = [...depositReminders(deposits, ref), ...bookingReminders(loadBookings(), ref, nowTime()), ...tripReminders(ref)];
  return all.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
}

const DISMISSED_MAX_AGE_DAYS = 30;

/**
 * ניקוי רשימת-ההסתרות לפי גיל, לא לפי "קיים ברשימה הנוכחית": הרשימה הנוכחית
 * תלויה בטיול הפעיל, וניקוי לפיה היה מוחק הסתרות של טיולים אחרים בכל
 * החלפת-טיול. כל מזהה-תזכורת מסתיים בתאריך האירוע (YYYY-MM-DD); מזהה
 * שהתאריך שלו ישן מ-30 יום נמחק. מזהה בלי תאריך שניתן לפענח — נשמר.
 */
export function pruneDismissedReminderIds(ids: string[], todayISO: string, maxAgeDays = DISMISSED_MAX_AGE_DAYS): string[] {
  const cutoff = addDays(todayISO, -maxAgeDays);
  return ids.filter((id) => {
    const m = /(\d{4}-\d{2}-\d{2})$/.exec(id);
    if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) return true;
    return m[1]! >= cutoff;
  });
}

/** מזהי-תזכורות שהמשתמש הסתיר (בכל הטיולים), אחרי ניקוי ישנים. */
export function loadDismissedReminders(): string[] {
  const stored = loadJSON<string[]>(SK_DISMISSED, []);
  const pruned = pruneDismissedReminderIds(stored, today());
  if (pruned.length !== stored.length) saveJSON(SK_DISMISSED, pruned);
  return pruned;
}
export function saveDismissedReminders(ids: string[]) {
  saveJSON(SK_DISMISSED, ids);
}
