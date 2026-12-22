"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, Badge, DangerButton, PrimaryButton, SecondaryButton, Ltr, PhoneIcon, CarIcon, ChevronIcon, COLOR, SPACE } from "../design-system";
import { today, LOCAL_DATA_CHANGED_EVENT } from "../wallet-data";
import { loadBookings, updateBooking, type Booking } from "../bookings-data";
import { BOOKING_STATUS_BADGE, VEHICLE_LABEL, combineDateTime, dayCountdownLabel, fmtDate, nextTransportLeg, realCountdown, transportLegs } from "../booking-schedule";

/**
 * מסך "הסעה ותחבורה" (14) — הזמנות-ההסעה האמיתיות של הטיול הפעיל
 * (bookings-data, category "transport"). אין שירות-הסעות חי, ולכן אין כאן
 * שם-נהג/דירוג/לוחית מומצאים — רק מה שהמשתמש הזין בהזמנה. כל ערך ניתן-
 * לעריכה במסך פרטי-ההזמנה (/bookings/[id]); "ביטול" משנה את הסטטוס בפועל.
 */
export default function TransportScreen() {
  const router = useRouter();
  const [rides, setRides] = useState<Booking[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => new Date(0));

  function load() {
    setRides(loadBookings().filter((b) => b.category === "transport"));
    setLoaded(true);
  }

  // קריאת localStorage רק אחרי mount (כמו שאר המסכים) — אין hydration mismatch.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    load();
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    window.addEventListener(LOCAL_DATA_CHANGED_EVENT, load);
    return () => {
      clearInterval(id);
      window.removeEventListener(LOCAL_DATA_CHANGED_EVENT, load);
    };
  }, []);

  const todayStr = today();
  const isUpcoming = (b: Booking) => b.status !== "cancelled" && nextTransportLeg(b, now, todayStr) !== null;
  const upcoming = rides.filter(isUpcoming).sort((a, b) => {
    const la = nextTransportLeg(a, now, todayStr)!;
    const lb = nextTransportLeg(b, now, todayStr)!;
    return `${la.date}${la.time ?? ""}`.localeCompare(`${lb.date}${lb.time ?? ""}`);
  });
  const past = rides.filter((b) => !isUpcoming(b)).sort((a, b) => b.checkIn.localeCompare(a.checkIn));

  function handleCancel(b: Booking) {
    if (!confirm(`לבטל את ההזמנה "${b.title}"?`)) return;
    updateBooking(b.id, { status: "cancelled" });
    load();
  }

  return (
    <ScreenShell>
      <ScreenHeader title="הסעה ותחבורה" />

      {!loaded ? null : rides.length === 0 ? (
        <Card style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.md }}>
          <div style={{ fontSize: "13px", color: COLOR.textSecondary }}>עדיין לא נוספו הסעות לטיול הזה</div>
          <PrimaryButton onClick={() => router.push("/bookings/new?category=transport")}>+ הוספת הסעה</PrimaryButton>
        </Card>
      ) : (
        <>
          {upcoming.length === 0 ? (
            <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>אין הסעות קרובות</Card>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
              {upcoming.map((b) => (
                <RideCard key={b.id} booking={b} now={now} todayStr={todayStr} onCancel={() => handleCancel(b)} />
              ))}
            </div>
          )}

          {past.length > 0 ? (
            <>
              <div style={{ fontSize: "12.5px", fontWeight: 800, color: COLOR.textSecondary }}>קודמות ומבוטלות ({past.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {past.map((b) => (
                  <RideCard key={b.id} booking={b} now={now} todayStr={todayStr} />
                ))}
              </div>
            </>
          ) : null}

          <SecondaryButton onClick={() => router.push("/bookings/new?category=transport")}>+ הוספת הסעה</SecondaryButton>
        </>
      )}
    </ScreenShell>
  );
}

function RideCard({ booking: b, now, todayStr, onCancel }: { booking: Booking; now: Date; todayStr: string; onCancel?: () => void }) {
  const next = b.status !== "cancelled" ? nextTransportLeg(b, now, todayStr) : null;
  const countdown = next ? realCountdown(combineDateTime(next.date, next.time), dayCountdownLabel(next.date, todayStr), now) : null;
  const legs = transportLegs(b);
  const badge = BOOKING_STATUS_BADGE[b.status];

  return (
    <Card style={{ opacity: b.status === "cancelled" ? 0.7 : 1 }}>
      <Link href={`/bookings/${b.id}`} style={{ textDecoration: "none", color: "inherit", display: "flex", alignItems: "center", gap: SPACE.md }} aria-label={`פרטי ועריכת ההזמנה ${b.title}`}>
        <CarIcon />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>{b.title}</div>
          {b.vehicleType ? <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>{VEHICLE_LABEL[b.vehicleType]}</div> : null}
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
        <ChevronIcon />
      </Link>

      {countdown && next ? (
        <div style={{ marginTop: SPACE.md, textAlign: "center" }}>
          <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>{next.leg === "return" ? "איסוף לחזור" : "איסוף"}</div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: countdown.color }}>{countdown.text}</div>
        </div>
      ) : null}

      <div style={{ marginTop: SPACE.md, display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", color: COLOR.textSecondary }}>
        {legs.map((l) => (
          <div key={l.leg} style={{ display: "flex", justifyContent: "space-between" }}>
            <span>{l.leg === "return" ? "חזור" : b.isRoundTrip ? "הלוך" : "איסוף"}</span>
            <span style={{ color: COLOR.textPrimary, fontWeight: 600 }}>
              <Ltr text={fmtDate(l.date)} />
              {l.time ? <> · <Ltr text={l.time} /></> : null}
            </span>
          </div>
        ))}
        {b.address ? (
          <div style={{ display: "flex", justifyContent: "space-between", gap: SPACE.sm }}>
            <span>כתובת</span>
            <span style={{ color: COLOR.textPrimary, fontWeight: 600, textAlign: "end", minWidth: 0 }}>{b.address}</span>
          </div>
        ) : null}
        {b.confirmationNumber ? (
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>מספר הזמנה</span>
            <span style={{ color: COLOR.textPrimary, fontWeight: 600 }}><Ltr text={b.confirmationNumber} /></span>
          </div>
        ) : null}
      </div>

      {b.status !== "cancelled" && (b.phone || onCancel) ? (
        <div style={{ display: "flex", gap: SPACE.sm, marginTop: SPACE.md }}>
          {b.phone ? (
            <a
              href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}
              style={{ flex: 1, minHeight: "44px", borderRadius: "16px", border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: SPACE.sm, fontSize: "14px", fontWeight: 700 }}
            >
              <PhoneIcon /> התקשרות <Ltr text={b.phone} style={{ fontWeight: 500, fontSize: "12px", color: COLOR.textSecondary }} />
            </a>
          ) : null}
          {onCancel ? (
            <DangerButton onClick={onCancel} style={{ flex: 1, minHeight: "44px", fontSize: "14px" }}>
              ביטול הזמנה
            </DangerButton>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
