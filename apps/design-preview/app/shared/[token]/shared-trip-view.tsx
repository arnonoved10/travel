"use client";

import { LegalLinks } from "../../legal-links";
import { ScreenShell, PageTitle, Card, Badge, TextMuted, COLOR, SPACE, FONT } from "../../design-system";
import { FlagIcon, COUNTRY_BY_CODE } from "../../country-currency-data";
import type { SharedBooking, SharedTripSnapshot } from "../../cloud-sync/share";

/** תצוגת טיול משותף — לקריאה בלבד, בלי ניווט האפליקציה ובלי שום פעולת עריכה. */

const BOOKING_LABEL: Record<SharedBooking["category"], string> = {
  hotel: "מלון",
  flight: "טיסה",
  transport: "הסעה",
  car: "רכב",
  attraction: "אטרקציה",
};

// תאריכים הם "YYYY-MM-DD" — מפרקים ידנית כדי שלא יזוזו יום לפי אזור-הזמן.
function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
}
function fmtRange(start: string, end?: string): string {
  if (!start) return "";
  return end && end !== start ? `${fmtDate(start)} – ${fmtDate(end)}` : fmtDate(start);
}
function weekday(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("he-IL", { weekday: "long" });
}

function SectionTitle({ children }: { children: string }) {
  return <h2 style={{ margin: `0 0 ${SPACE.sm}px`, ...FONT.cardTitle, color: COLOR.textPrimary }}>{children}</h2>;
}

function bookingTimes(b: SharedBooking): string {
  const parts: string[] = [fmtRange(b.checkIn, b.checkOut)];
  if (b.flightNumber) parts.push(`טיסה ${b.flightNumber}`);
  if (b.departTime) parts.push(`המראה ${b.departTime}`);
  if (b.pickupTime) parts.push(`איסוף ${b.pickupTime}`);
  if (b.isRoundTrip && b.returnPickupTime) parts.push(`חזור ${b.returnPickupTime}`);
  return parts.filter(Boolean).join(" · ");
}

export function SharedTripView({ snapshot }: { snapshot: SharedTripSnapshot }) {
  const { trip, stops, activities, bookings } = snapshot;
  const days = Object.keys(activities).sort();
  const countryName = COUNTRY_BY_CODE[trip.countryCode]?.nameHe;

  return (
    <ScreenShell noBottomPad>
      <PageTitle title="טיול משותף" right={<Badge tone="muted">לקריאה בלבד</Badge>} />

      <Card>
        <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
          {trip.countryCode ? <FlagIcon countryCode={trip.countryCode} size={26} /> : null}
          <span style={{ fontSize: "18px", fontWeight: 700, color: COLOR.textPrimary }}>{trip.name}</span>
        </div>
        <TextMuted style={{ marginTop: SPACE.sm }}>
          {[countryName, fmtRange(trip.startDate, trip.endDate), trip.nights ? `${trip.nights} לילות` : "", trip.travelers ? `${trip.travelers} נוסעים` : ""].filter(Boolean).join(" · ")}
        </TextMuted>
      </Card>

      {stops.length ? (
        <Card>
          <SectionTitle>המסלול</SectionTitle>
          <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: SPACE.md }}>
            {stops.map((s, i) => (
              <li key={`${s.city}-${s.startDate}-${i}`} style={{ borderBottom: i < stops.length - 1 ? `1px solid ${COLOR.border}` : "none", paddingBottom: i < stops.length - 1 ? SPACE.md : 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
                  {s.countryCode ? <FlagIcon countryCode={s.countryCode} size={18} /> : null}
                  <span style={{ ...FONT.body, fontWeight: 700, color: COLOR.textPrimary }}>{s.city}</span>
                  <span style={{ ...FONT.small, color: COLOR.textSecondary }}>{fmtRange(s.startDate, s.endDate)}</span>
                </div>
                {s.hotel ? <TextMuted style={{ marginTop: SPACE.xs }}>מלון: {s.hotel}</TextMuted> : null}
                {s.attractions?.length ? <TextMuted style={{ marginTop: SPACE.xs }}>אטרקציות: {s.attractions.join(", ")}</TextMuted> : null}
                {s.restaurants?.length ? <TextMuted style={{ marginTop: SPACE.xs }}>מסעדות: {s.restaurants.join(", ")}</TextMuted> : null}
                {s.transportToNext && i < stops.length - 1 ? <TextMuted style={{ marginTop: SPACE.xs }}>לתחנה הבאה: {s.transportToNext}</TextMuted> : null}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      {days.length ? (
        <Card>
          <SectionTitle>התוכנית היומית</SectionTitle>
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.lg }}>
            {days.map((date) => (
              <section key={date}>
                <div style={{ ...FONT.small, fontWeight: 700, color: COLOR.primaryLight, marginBottom: SPACE.xs }}>
                  {weekday(date)} {fmtDate(date)}
                </div>
                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: SPACE.xs }}>
                  {(activities[date] ?? []).map((a, i) => (
                    <li key={`${date}-${i}`} style={{ display: "flex", gap: SPACE.sm, ...FONT.small, color: COLOR.textPrimary }}>
                      {a.time ? <span style={{ color: COLOR.textSecondary, minWidth: "42px" }}>{a.time}</span> : null}
                      <span style={{ minWidth: 0 }}>
                        {a.title}
                        {a.location ? <span style={{ color: COLOR.textSecondary }}> · {a.location}</span> : null}
                        {a.durationLabel ? <span style={{ color: COLOR.textSecondary }}> · {a.durationLabel}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Card>
      ) : null}

      {bookings.length ? (
        <Card>
          <SectionTitle>הזמנות</SectionTitle>
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: SPACE.md }}>
            {bookings.map((b, i) => (
              <li key={`${b.title}-${b.checkIn}-${i}`} style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: SPACE.sm }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...FONT.body, fontWeight: 700, color: COLOR.textPrimary }}>{b.title}</div>
                  <TextMuted>{bookingTimes(b)}</TextMuted>
                </div>
                <div style={{ display: "flex", gap: SPACE.xs, flexShrink: 0 }}>
                  <Badge tone="primary">{BOOKING_LABEL[b.category]}</Badge>
                  <Badge tone={b.status === "confirmed" ? "success" : "warning"}>{b.status === "confirmed" ? "מאושר" : "ממתין"}</Badge>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {!stops.length && !days.length && !bookings.length ? <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>עדיין לא נוספו פרטים לטיול הזה.</Card> : null}

      <TextMuted style={{ textAlign: "center" }}>
        {snapshot.sharedAt ? `עודכן ${fmtDate(snapshot.sharedAt)} · ` : ""}שותף מתוך Trip Master
      </TextMuted>
      <LegalLinks />
    </ScreenShell>
  );
}

export function SharedTripUnavailable({ reason }: { reason: "not-found" | "not-configured" | "error" }) {
  const text =
    reason === "not-found"
      ? "הקישור אינו בתוקף — ייתכן שהוא בוטל על ידי מי ששיתף אותו, או שהועתק באופן חלקי."
      : reason === "not-configured"
        ? "שיתוף טיולים בקישור עדיין לא זמין — הוא דורש חיבור לענן שטרם הוגדר."
        : "לא הצלחנו לטעון את הטיול כרגע. נסו לרענן בעוד רגע.";
  return (
    <ScreenShell noBottomPad>
      <PageTitle title="טיול משותף" />
      <Card style={{ textAlign: "center", color: COLOR.textSecondary, lineHeight: 1.6 }}>{text}</Card>
    </ScreenShell>
  );
}
