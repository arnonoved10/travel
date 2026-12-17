"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, Badge, PrimaryButton, SecondaryButton, Ltr, Money, CarIcon, ChevronIcon, NavigateIcon, COLOR, SPACE } from "../design-system";
import { today, LOCAL_DATA_CHANGED_EVENT } from "../wallet-data";
import { loadBookings, type Booking } from "../bookings-data";
import { BOOKING_STATUS_BADGE, fmtDate } from "../booking-schedule";

/**
 * מסך "השכרת רכב" (36) — הזמנות-הרכב האמיתיות של הטיול הפעיל
 * (bookings-data, category "car"). אין חיבור לספק-השכרה; מוצג רק מה
 * שהמשתמש הזין, וכל ערך ניתן-לעריכה במסך פרטי-ההזמנה (/bookings/[id]).
 */
export default function RentalScreen() {
  const router = useRouter();
  const [cars, setCars] = useState<Booking[]>([]);
  const [loaded, setLoaded] = useState(false);

  // קריאת localStorage רק אחרי mount (כמו שאר המסכים) — אין hydration mismatch.
  useEffect(() => {
    const load = () => {
      setCars(loadBookings().filter((b) => b.category === "car"));
      setLoaded(true);
    };
    load();
    window.addEventListener(LOCAL_DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(LOCAL_DATA_CHANGED_EVENT, load);
  }, []);

  const todayStr = today();
  // פעילה/קרובה = לא בוטלה ותאריך-ההחזרה (או האיסוף, אם אין החזרה) עוד לא עבר.
  const isCurrent = (b: Booking) => b.status !== "cancelled" && (b.checkOut ?? b.checkIn) >= todayStr;
  const current = cars.filter(isCurrent).sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const past = cars.filter((b) => !isCurrent(b)).sort((a, b) => b.checkIn.localeCompare(a.checkIn));

  return (
    <ScreenShell>
      <ScreenHeader title="השכרת רכב" />

      {!loaded ? null : cars.length === 0 ? (
        <Card style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.md }}>
          <div style={{ fontSize: "13px", color: COLOR.textSecondary }}>עדיין לא נוספו השכרות רכב לטיול הזה</div>
          <PrimaryButton onClick={() => router.push("/bookings/new?category=car")}>+ הוספת השכרת רכב</PrimaryButton>
        </Card>
      ) : (
        <>
          {current.length === 0 ? (
            <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>אין השכרות פעילות או קרובות</Card>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
              {current.map((b) => (
                <CarCard key={b.id} booking={b} active={b.checkIn <= todayStr} />
              ))}
            </div>
          )}

          {past.length > 0 ? (
            <>
              <div style={{ fontSize: "12.5px", fontWeight: 800, color: COLOR.textSecondary }}>קודמות ומבוטלות ({past.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {past.map((b) => (
                  <CarCard key={b.id} booking={b} active={false} />
                ))}
              </div>
            </>
          ) : null}

          <SecondaryButton onClick={() => router.push("/bookings/new?category=car")}>+ הוספת השכרת רכב</SecondaryButton>
        </>
      )}
    </ScreenShell>
  );
}

function CarCard({ booking: b, active }: { booking: Booking; active: boolean }) {
  const badge = BOOKING_STATUS_BADGE[b.status];
  return (
    <Card style={{ opacity: b.status === "cancelled" ? 0.7 : 1 }}>
      <Link href={`/bookings/${b.id}`} style={{ textDecoration: "none", color: "inherit", display: "flex", alignItems: "center", gap: SPACE.md }} aria-label={`פרטי ועריכת ההזמנה ${b.title}`}>
        <div style={{ width: "48px", height: "40px", borderRadius: "10px", background: COLOR.cardElevated, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <CarIcon size={24} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>{b.title}</div>
          {active ? <div style={{ fontSize: "11px", color: COLOR.success, fontWeight: 700 }}>ההשכרה פעילה כעת</div> : null}
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
        <ChevronIcon />
      </Link>

      <div style={{ marginTop: SPACE.md }}>
        <Row label="איסוף" value={<Ltr text={fmtDate(b.checkIn)} />} />
        {b.checkOut ? <Row label="החזרה" value={<Ltr text={fmtDate(b.checkOut)} />} /> : null}
        {b.address ? <Row label="מיקום איסוף" value={b.address} /> : null}
        {b.totalPrice ? <Row label="מחיר" value={<Money text={b.totalPrice} />} /> : null}
        {b.confirmationNumber ? <Row label="מספר הזמנה" value={<Ltr text={b.confirmationNumber} />} /> : null}
      </div>

      {b.address ? (
        <SecondaryButton
          onClick={() => window.open(`https://www.openstreetmap.org/search?query=${encodeURIComponent(b.address!)}`, "_blank", "noopener,noreferrer")}
          style={{ marginTop: SPACE.md, minHeight: "40px", fontSize: "13.5px" }}
        >
          <NavigateIcon size={16} /> נווט למיקום האיסוף
        </SecondaryButton>
      ) : null}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: SPACE.sm, padding: "7px 0", borderBottom: `1px solid ${COLOR.border}` }}>
      <span style={{ fontSize: "12px", color: COLOR.textSecondary }}>{label}</span>
      <span style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textPrimary, textAlign: "end" }}>{value}</span>
    </div>
  );
}
