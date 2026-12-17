"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ScreenShell, PageTitle, BottomNav, Card, Badge, CloseIcon, COLOR, SPACE, RADIUS } from "../design-system";
import { allTrips, activeTrip, currentScopeTripId, disambiguatedTripName } from "../trips-data";
import { countDatesWithoutActivity, firstDateWithoutActivity } from "../trip-content";
import { loadBookings, FLIGHT_STATUS_LABEL, type Booking } from "../bookings-data";
import { loadJSON, saveJSON, tripScopedKey, formatMoney, today, nowTime, SK, type Deposit } from "../wallet-data";

/** מסך "מרכז ההתראות" (30) — תזכורות אמיתיות שנגזרות מהנתונים של
 * המשתמש (localStorage) בכל פתיחה של המסך. אין שירות-Push מחובר: שום
 * התראה לא נשלחת למכשיר, היא רק מוצגת כאן. הזמנות ופיקדונות תלויי-טיול
 * (currentScopeTripId) — ולכן מהטיול הנוכחי בלבד. */

const SK_DISMISSED = "design-preview-dismissed-notifications-v1";
const LOOKAHEAD_DAYS = 7;

type Tone = "danger" | "warning" | "primary";

interface Reminder {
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

function buildReminders(): Reminder[] {
  const ref = today();
  const scopeTripId = currentScopeTripId();
  const deposits = loadJSON<Deposit[]>(tripScopedKey(SK.deposits, scopeTripId), []);
  const all = [...depositReminders(deposits, ref), ...bookingReminders(loadBookings(), ref, nowTime()), ...tripReminders(ref)];
  return all.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
}

const TONE_COLOR: Record<Tone, string> = { danger: COLOR.danger, warning: COLOR.warning, primary: COLOR.primaryLight };

function ReminderCard({ r, onDismiss }: { r: Reminder; onDismiss: () => void }) {
  const c = TONE_COLOR[r.tone];
  return (
    <li style={{ display: "flex", alignItems: "flex-start", gap: SPACE.sm, background: COLOR.card, border: `1px solid ${r.tone === "primary" ? COLOR.border : `${c}55`}`, borderInlineStart: `3px solid ${c}`, borderRadius: `${RADIUS.card}px`, padding: "12px 14px" }}>
      <Link href={r.href} style={{ flex: 1, minWidth: 0, textDecoration: "none" }}>
        <span style={{ display: "block", fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{r.title}</span>
        <span style={{ display: "block", fontSize: "11.5px", color: COLOR.textSecondary, marginTop: "2px" }}>{r.body}</span>
        <span style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: COLOR.primaryLight, marginTop: SPACE.xs }}>{r.actionLabel} ←</span>
      </Link>
      <button type="button" aria-label={`הסתר את התזכורת: ${r.title}`} onClick={onDismiss} style={{ background: "transparent", border: "none", padding: 6, margin: -4, cursor: "pointer", display: "flex", flexShrink: 0 }}>
        <CloseIcon size={14} color={COLOR.textSecondary} />
      </button>
    </li>
  );
}

export default function NotificationsScreen() {
  // נגזר רק אחרי mount (localStorage + תאריך נוכחי) — למניעת אי-התאמת hydration.
  const [reminders, setReminders] = useState<Reminder[] | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [hasActiveTrip, setHasActiveTrip] = useState(false);

  useEffect(() => {
    const list = buildReminders();
    const ids = new Set(list.map((r) => r.id));
    const stored = loadJSON<string[]>(SK_DISMISSED, []);
    // מנקים מזהים של תזכורות שכבר לא קיימות (עבר זמנן / נמחקו) — כדי שהרשימה לא תגדל לעד.
    const pruned = stored.filter((id) => ids.has(id));
    if (pruned.length !== stored.length) saveJSON(SK_DISMISSED, pruned);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setReminders(list);
    setDismissed(pruned);
    setHasActiveTrip(!!activeTrip());
  }, []);

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    saveJSON(SK_DISMISSED, next);
  }
  function restoreAll() {
    setDismissed([]);
    saveJSON(SK_DISMISSED, []);
  }

  const ref = reminders ? today() : "";
  const visible = (reminders ?? []).filter((r) => !dismissed.includes(r.id));
  const urgent = visible.filter((r) => r.date <= ref);
  const upcoming = visible.filter((r) => r.date > ref);

  return (
    <ScreenShell>
      <PageTitle title="מרכז ההתראות" right={visible.length > 0 ? <Badge tone={urgent.length > 0 ? "danger" : "primary"}>{visible.length}</Badge> : undefined} />

      <div style={{ fontSize: "11px", color: COLOR.textSecondary, lineHeight: 1.5 }}>
        התזכורות כאן מחושבות מהנתונים שלך בכל פתיחה של המסך — לא נשלחות התראות Push למכשיר. הזמנות ופיקדונות נבדקים בטיול הנוכחי בלבד{hasActiveTrip ? "" : " (אין כרגע טיול פעיל)"}; אירועים נבדקים לשבוע הקרוב.
      </div>

      {reminders === null ? null : visible.length === 0 ? (
        <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px", lineHeight: 1.6 }}>
          {reminders.length === 0 ? "אין כרגע תזכורות — אין טיסות, הסעות או צ'ק-אין בשבוע הקרוב, אין פיקדונות שמועד החזרתם הגיע, וכל ימי הטיול הפעיל מתוכננים." : "הסתרת את כל התזכורות הנוכחיות."}
        </Card>
      ) : (
        <>
          {urgent.length > 0 ? (
            <section>
              <h2 style={{ margin: `0 0 ${SPACE.sm}px`, fontSize: "12.5px", fontWeight: 700, color: COLOR.danger }}>דורש טיפול · היום</h2>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {urgent.map((r) => (
                  <ReminderCard key={r.id} r={r} onDismiss={() => dismiss(r.id)} />
                ))}
              </ul>
            </section>
          ) : null}
          {upcoming.length > 0 ? (
            <section>
              <h2 style={{ margin: `0 0 ${SPACE.sm}px`, fontSize: "12.5px", fontWeight: 700, color: COLOR.textSecondary }}>בימים הקרובים</h2>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {upcoming.map((r) => (
                  <ReminderCard key={r.id} r={r} onDismiss={() => dismiss(r.id)} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {dismissed.length > 0 ? (
        <button type="button" onClick={restoreAll} style={{ alignSelf: "center", background: "transparent", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 600, cursor: "pointer", padding: 6 }}>
          הצג שוב {dismissed.length === 1 ? "תזכורת מוסתרת אחת" : `${dismissed.length} תזכורות מוסתרות`}
        </button>
      ) : null}

      <BottomNav active="notifications" />
    </ScreenShell>
  );
}
