"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScreenShell, PageTitle, PillTabs, Card, Badge, PrimaryButton, SecondaryButton, Ltr, ChevronIcon, COLOR, SPACE } from "../design-system";
import { saveActivity } from "../trip-content";
import { today, LOCAL_DATA_CHANGED_EVENT } from "../wallet-data";
import { activeTrip, currentScopeTripId } from "../trips-data";
import { loadBookings, FLIGHT_STATUS_LABEL, type Booking } from "../bookings-data";
import { BOOKING_STATUS_BADGE, combineDateTime, dayCountdownLabel, fmtDate, isPastMoment, realCountdown } from "../booking-schedule";

const TABS = [
  { key: "upcoming" as const, label: "הבאות" },
  { key: "past" as const, label: "קודמות" },
];

/**
 * מסך "טיסות" (15) — הזמנות-הטיסה האמיתיות של הטיול הפעיל (bookings-data,
 * category "flight"), לא נתוני-דמו. כל ערך מוצג ניתן-לעריכה במסך פרטי-
 * ההזמנה (/bookings/[id]). "הוסף לטיול" יוצר פעילות אמיתית בתוכנית-היום.
 */
export default function FlightsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [flights, setFlights] = useState<Booking[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => new Date(0));
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  // קריאת localStorage רק אחרי mount (כמו שאר המסכים) — אין hydration mismatch.
  useEffect(() => {
    const load = () => {
      setFlights(loadBookings().filter((b) => b.category === "flight"));
      setLoaded(true);
    };
    load();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- current time must be read on the client after mount (SSR-safe)
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    window.addEventListener(LOCAL_DATA_CHANGED_EVENT, load);
    return () => {
      clearInterval(id);
      window.removeEventListener(LOCAL_DATA_CHANGED_EVENT, load);
    };
  }, []);

  const todayStr = today();
  const isUpcoming = (b: Booking) => b.status !== "cancelled" && !isPastMoment(b.checkIn, b.departTime, now, todayStr);
  const upcoming = flights.filter(isUpcoming).sort((a, b) => `${a.checkIn}${a.departTime ?? ""}`.localeCompare(`${b.checkIn}${b.departTime ?? ""}`));
  const past = flights.filter((b) => !isUpcoming(b)).sort((a, b) => `${b.checkIn}${b.departTime ?? ""}`.localeCompare(`${a.checkIn}${a.departTime ?? ""}`));
  const nextFlight = upcoming[0] ?? null;
  const list = tab === "upcoming" ? upcoming : past;

  function handleAddToTrip(b: Booking) {
    const trip = activeTrip();
    if (!trip) {
      setNotice("אין טיול פעיל — בחרו טיול כדי להוסיף אליו את הטיסה");
      return;
    }
    const notes = [b.confirmationNumber ? `מספר הזמנה: ${b.confirmationNumber}` : "", b.guests ? `נוסעים: ${b.guests}` : ""].filter(Boolean).join(" · ");
    // מזהה-פעילות קבוע לפי ההזמנה — לחיצה חוזרת מעדכנת ולא משכפלת.
    saveActivity(currentScopeTripId(), b.checkIn, {
      id: `act-flight-${b.id}`,
      time: b.departTime ?? "",
      durationLabel: "",
      title: `טיסה${b.flightNumber ? ` ${b.flightNumber}` : ""} · ${b.title}`,
      category: "עוד",
      location: b.address ?? "",
      notes,
    });
    setAddedIds((prev) => new Set(prev).add(b.id));
    setTimeout(() => router.push(`/trips/${trip.id}/plan?day=${b.checkIn}`), 600);
  }

  return (
    <ScreenShell>
      <PageTitle title="טיסות" />
      {loaded && flights.length > 0 ? <PillTabs options={TABS} value={tab} onChange={setTab} /> : null}

      {!loaded ? null : flights.length === 0 ? (
        <Card style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.md }}>
          <div style={{ fontSize: "13px", color: COLOR.textSecondary }}>עדיין לא נוספו טיסות לטיול הזה</div>
          <PrimaryButton onClick={() => router.push("/bookings/new?category=flight")}>+ הוספת טיסה</PrimaryButton>
        </Card>
      ) : (
        <>
          {tab === "upcoming" && nextFlight ? (
            <Card style={{ textAlign: "center" }}>
              <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>
                הטיסה הבאה · {nextFlight.flightNumber ? <Ltr text={nextFlight.flightNumber} /> : nextFlight.title}
              </div>
              {(() => {
                const c = realCountdown(combineDateTime(nextFlight.checkIn, nextFlight.departTime), dayCountdownLabel(nextFlight.checkIn, todayStr), now);
                return <div style={{ fontSize: "24px", fontWeight: 700, color: c.color, marginTop: "4px" }}>{c.text}</div>;
              })()}
              {!nextFlight.departTime ? (
                <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "4px" }}>
                  להצגת שעון מדויק <Link href={`/bookings/${nextFlight.id}`} style={{ color: COLOR.primaryLight }}>הוסיפו שעת המראה</Link>
                </div>
              ) : null}
            </Card>
          ) : null}

          {list.length === 0 ? (
            <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>
              {tab === "upcoming" ? "אין טיסות קרובות" : "אין טיסות קודמות להצגה"}
            </Card>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
              {list.map((b) => (
                <FlightCard key={b.id} booking={b} canAdd={tab === "upcoming"} added={addedIds.has(b.id)} onAdd={() => handleAddToTrip(b)} />
              ))}
            </div>
          )}

          {notice ? <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, textAlign: "center" }}>{notice}</div> : null}
          <SecondaryButton onClick={() => router.push("/bookings/new?category=flight")}>+ הוספת טיסה</SecondaryButton>
        </>
      )}
    </ScreenShell>
  );
}

function FlightCard({ booking: b, canAdd, added, onAdd }: { booking: Booking; canAdd: boolean; added: boolean; onAdd: () => void }) {
  const status: { tone: "success" | "warning" | "danger"; label: string } = b.flightStatus && b.status !== "cancelled" ? { tone: b.flightStatus === "cancelled" ? "danger" : b.flightStatus === "delayed" ? "warning" : "success", label: FLIGHT_STATUS_LABEL[b.flightStatus] } : BOOKING_STATUS_BADGE[b.status];
  return (
    <Card>
      <Link href={`/bookings/${b.id}`} style={{ textDecoration: "none", color: "inherit", display: "flex", alignItems: "center", gap: SPACE.md }} aria-label={`פרטי ועריכת ההזמנה ${b.title}`}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
            {b.flightNumber ? <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.primaryLight }}><Ltr text={b.flightNumber} /></span> : null}
            <span style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>{b.title}</span>
          </div>
          <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, marginTop: "4px" }}>
            <Ltr text={fmtDate(b.checkIn)} />
            {b.departTime ? <> · המראה <Ltr text={b.departTime} /></> : null}
          </div>
          {b.address ? <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "2px" }}>{b.address}</div> : null}
          {b.confirmationNumber ? (
            <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "2px" }}>
              מספר הזמנה: <Ltr text={b.confirmationNumber} />
            </div>
          ) : null}
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
        <ChevronIcon />
      </Link>
      {canAdd ? (
        <PrimaryButton onClick={onAdd} disabled={added} style={{ marginTop: SPACE.md, minHeight: "40px", fontSize: "13.5px" }}>
          {added ? "נוסף לתוכנית היום ✓" : "הוסף לתוכנית הטיול"}
        </PrimaryButton>
      ) : null}
    </Card>
  );
}
