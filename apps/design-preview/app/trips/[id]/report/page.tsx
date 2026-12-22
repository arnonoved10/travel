"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, PrimaryButton, Badge, COLOR, SPACE, DocumentIcon } from "../../../design-system";
import { FlagIcon, COUNTRY_BY_CODE } from "../../../country-currency-data";
import { findAnyTrip, activeTrip, readTripSnapshot, type DemoTrip, type TripSnapshot } from "../../../trips-data";
import { sortActivities } from "../../../trip-content";
import { CATEGORY_LABEL } from "../../../bookings-data";
import { formatMoney, categoryColor, today } from "../../../wallet-data";
import { getDemoCurrencyRatesAction, type DemoCurrencyResult } from "../../../actions";
import { datesInRange, makeConverter, summarizeExpenses } from "../../../trip-stats";
import { isSharedExpense } from "../../../split-logic";

/**
 * דוח-טיול מודפס (הועבר מ-apps/web/app/(app)/trips/[tripId]/report): סיכום
 * נקי של טיול אחד — תאריכים/יעדים, תוכנית יום-אחר-יום, הזמנות, הוצאות לפי
 * קטגוריה במטבע-הבסיס של הטיול ותקציב מול ביצוע. כל הנתונים נקראים לפי
 * מזהה-הטיול שב-URL (readTripSnapshot) — לא לפי הטיול-הפעיל — כך שגם דוח
 * של טיול היסטורי/עתידי מציג את הנתונים שלו. "הדפסה / שמירה כ-PDF" משתמש
 * ב-window.print() עם CSS-הדפסה (שחור-על-לבן, בלי כפתורים/ניווט).
 */

const BOOKING_STATUS_LABEL = { confirmed: "מאושרת", pending: "ממתינה", cancelled: "בוטלה" } as const;

const PRINT_CSS = `
@media print {
  @page { margin: 14mm; }
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  .trip-report, .trip-report * { visibility: visible !important; }
  .trip-report { position: absolute; inset-inline: 0; top: 0; padding: 0 !important; }
  .trip-report, .trip-report * { color: #000 !important; background: transparent !important; box-shadow: none !important; border-color: #bbb !important; }
  .trip-report .no-print { display: none !important; }
  .trip-report section { break-inside: avoid-page; }
  .trip-report .day-block { break-inside: avoid; }
}
`;

function fmtDate(iso: string, withYear = true) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("he-IL", { weekday: withYear ? undefined : "short", day: "2-digit", month: "2-digit", year: withYear ? "numeric" : undefined });
}

/** זמן-עדכון השערים (ISO מהספק) בתצוגה מקומית בעברית — תאריך, ושעה כשקיימת. */
function formatRatesAsOf(asOf: string): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(asOf);
  const d = new Date(dateOnly ? `${asOf}T00:00:00` : asOf);
  if (Number.isNaN(d.getTime())) return asOf;
  return dateOnly
    ? d.toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "numeric" })
    : d.toLocaleString("he-IL", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function TripReportScreen() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [trip, setTrip] = useState<DemoTrip | null | undefined>(undefined);
  const [snapshot, setSnapshot] = useState<TripSnapshot | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [rates, setRates] = useState<{ status: "loading" | "success" | "error"; data: DemoCurrencyResult | null }>({ status: "loading", data: null });

  useEffect(() => {
    const found = findAnyTrip(params.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setTrip(found);
    if (found) {
      setSnapshot(readTripSnapshot(found.id));
      setIsActive(activeTrip()?.id === found.id);
    }
  }, [params.id]);

  useEffect(() => {
    getDemoCurrencyRatesAction()
      .then((res) => setRates({ status: res ? "success" : "error", data: res }))
      .catch(() => setRates({ status: "error", data: null }));
  }, []);

  if (trip === undefined) return null;
  if (trip === null || !snapshot) {
    return (
      <ScreenShell>
        <ScreenHeader title="דוח טיול" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>הטיול לא נמצא</Card>
      </ScreenShell>
    );
  }

  const { stops, activities, bookings, expenses, baseCurrency, budget } = snapshot;
  const convert = makeConverter(rates.data?.ratesToILS ?? null);
  const summary = summarizeExpenses(expenses, baseCurrency, convert);
  const unconvertedEntries = Object.entries(summary.unconverted);
  const budgetInBase = budget ? convert(budget.amount, budget.currency, baseCurrency) : null;

  const countries = Array.from(new Set([trip.countryCode, ...stops.map((s) => s.countryCode)].filter(Boolean)));
  const cities = Array.from(new Set(stops.map((s) => s.city).filter(Boolean)));
  // ימי-הטיול + כל תאריך-פעילות שחורג מהטווח (למשל אחרי קיצור-תאריכים) —
  // כדי שפעילות לא "תיעלם" מהדוח רק כי היא מחוץ לטווח.
  const tripDates = datesInRange(trip.startDate, trip.endDate);
  const extraDates = Object.keys(activities).filter((d) => (activities[d]?.length ?? 0) > 0 && !tripDates.includes(d));
  const allDates = [...tripDates, ...extraDates].sort();
  const sortedBookings = [...bookings].sort((a, b) => a.checkIn.localeCompare(b.checkIn));

  return (
    <ScreenShell>
      <style>{PRINT_CSS}</style>
      <div className="trip-report" style={{ display: "flex", flexDirection: "column", gap: SPACE.lg }}>
        <div className="no-print" style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
          <ScreenHeader title="דוח טיול" subtitle="סיכום להדפסה או לשמירה כ-PDF" />
          <PrimaryButton onClick={() => window.print()}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <DocumentIcon color="#fff" size={16} />
              הדפסה / שמירה כ-PDF
            </span>
          </PrimaryButton>
        </div>

        {/* כותרת-הדוח */}
        <section>
          <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
            <FlagIcon countryCode={trip.countryCode} size={26} />
            <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 800, color: COLOR.textPrimary }}>{trip.name}</h1>
          </div>
          <div style={{ marginTop: SPACE.xs, fontSize: "13px", color: COLOR.textSecondary }}>
            {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)} · {trip.nights + 1} ימים · {trip.nights} לילות · {trip.travelers} נוסעים
          </div>
          <div style={{ marginTop: SPACE.xs, fontSize: "13px", color: COLOR.textPrimary }}>
            <strong>מדינות:</strong> {countries.map((c) => COUNTRY_BY_CODE[c]?.nameHe ?? c).join(", ")}
            {cities.length > 0 ? (
              <>
                {" · "}
                <strong>יעדים:</strong> {cities.join(" ← ")}
              </>
            ) : null}
          </div>
          <EditLink label="עריכת פרטי הטיול" onClick={() => router.push(`/trips/${trip.id}`)} />
        </section>

        {/* תוכנית יום-אחר-יום */}
        <ReportSection title="תוכנית יום-אחר-יום" editLabel="עריכת התוכנית" onEdit={() => router.push(`/trips/${trip.id}/plan`)}>
          {stops.length === 0 && Object.keys(activities).length === 0 ? (
            <Empty>עדיין לא הוגדרו תחנות או פעילויות לטיול הזה.</Empty>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
              {allDates.map((date, i) => {
                const stop = stops.find((s) => date >= s.startDate && date <= s.endDate);
                const dayActs = sortActivities(activities[date] ?? []);
                const outside = !tripDates.includes(date);
                return (
                  <div key={date} className="day-block" style={{ borderBottom: `1px solid ${COLOR.border}`, paddingBottom: SPACE.sm }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: SPACE.sm, flexWrap: "wrap" }}>
                      <span style={{ fontSize: "13px", fontWeight: 800, color: COLOR.textPrimary }}>{outside ? "מחוץ לתאריכי הטיול" : `יום ${i + 1}`}</span>
                      <span style={{ fontSize: "12px", color: COLOR.textSecondary }}>{fmtDate(date, false)}</span>
                      {stop ? <span style={{ fontSize: "12px", color: COLOR.textPrimary, minWidth: 0 }}>· {stop.city}{stop.hotel ? ` (לינה: ${stop.hotel})` : ""}</span> : null}
                    </div>
                    {dayActs.length > 0 ? (
                      <ul style={{ margin: "4px 0 0", paddingInlineStart: "18px", fontSize: "12.5px", color: COLOR.textPrimary }}>
                        {dayActs.map((a) => (
                          <li key={a.id}>
                            {a.time ? <span dir="ltr">{a.time}</span> : null} {a.title}
                            {a.location ? <span style={{ color: COLOR.textSecondary }}> · {a.location}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div style={{ fontSize: "12px", color: COLOR.textSecondary, marginTop: "2px" }}>אין פעילויות מתוכננות</div>
                    )}
                  </div>
                );
              })}
              {stops.some((s) => s.transportToNext.trim()) ? (
                <div style={{ fontSize: "12.5px", color: COLOR.textPrimary }}>
                  <strong>מעברים בין יעדים:</strong>{" "}
                  {stops
                    .slice(0, -1)
                    .map((s, i) => `${s.city} ← ${stops[i + 1]!.city}: ${s.transportToNext.trim() || "לא הוגדר"}`)
                    .join(" · ")}
                </div>
              ) : null}
            </div>
          )}
        </ReportSection>

        {/* הזמנות */}
        <ReportSection
          title="הזמנות"
          editLabel={isActive ? "ניהול הזמנות" : undefined}
          onEdit={isActive ? () => router.push("/bookings") : undefined}
          note={!isActive ? "עריכת הזמנות אפשרית רק כשהטיול הזה מוגדר כטיול הפעיל (בסקירת הטיול)." : undefined}
        >
          {sortedBookings.length === 0 ? (
            <Empty>אין הזמנות רשומות לטיול הזה.</Empty>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", color: COLOR.textPrimary }}>
              <thead>
                <tr style={{ textAlign: "start", color: COLOR.textSecondary }}>
                  <Th>סוג</Th>
                  <Th>שם</Th>
                  <Th>תאריכים</Th>
                  <Th>אישור</Th>
                  <Th>סטטוס</Th>
                </tr>
              </thead>
              <tbody>
                {sortedBookings.map((b) => (
                  <tr key={b.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                    <Td>{CATEGORY_LABEL[b.category]}</Td>
                    <Td>
                      {b.title}
                      {b.flightNumber ? (
                        <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>
                          טיסה <bdi dir="ltr">{b.flightNumber}</bdi>
                        </div>
                      ) : null}
                    </Td>
                    <Td>
                      {fmtDate(b.checkIn)}
                      {b.checkOut ? ` – ${fmtDate(b.checkOut)}` : ""}
                    </Td>
                    <Td>
                      <span dir="ltr">{b.confirmationNumber || "—"}</span>
                    </Td>
                    <Td>{BOOKING_STATUS_LABEL[b.status]}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </ReportSection>

        {/* הוצאות */}
        <ReportSection
          title={`הוצאות (במטבע הבסיס: ${baseCurrency})`}
          editLabel={isActive ? "ניהול הוצאות" : undefined}
          onEdit={isActive ? () => router.push("/expenses") : undefined}
          note={!isActive ? "עריכת הוצאות ותקציב אפשרית רק כשהטיול הזה מוגדר כטיול הפעיל." : undefined}
        >
          {expenses.length === 0 ? (
            <Empty>אין הוצאות רשומות לטיול הזה.</Empty>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {rates.status === "loading" ? <div style={{ fontSize: "12px", color: COLOR.textSecondary }}>טוען שערי חליפין...</div> : null}
              {rates.status === "error" ? <div style={{ fontSize: "12px", color: COLOR.warning }}>לא ניתן לטעון שערי חליפין — מוצגות רק הוצאות שכבר במטבע הבסיס.</div> : null}
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px", fontWeight: 800, color: COLOR.textPrimary }}>
                <span>סה״כ ({summary.expenseCount} הוצאות)</span>
                <span dir="ltr">{formatMoney(summary.total, baseCurrency)}</span>
              </div>
              {expenses.some(isSharedExpense) ? <div style={{ fontSize: "11.5px", color: COLOR.textSecondary }}>כולל רק את החלק שלי בהוצאות משותפות (גם בהשוואה לתקציב)</div> : null}
              {summary.byCategory.map((c) => (
                <div key={c.category} style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", color: COLOR.textPrimary }}>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", background: categoryColor(c.category, {}) }} />
                    {c.category}
                  </span>
                  <span dir="ltr">
                    {formatMoney(c.amount, baseCurrency)} ({summary.total > 0 ? Math.round((c.amount / summary.total) * 100) : 0}%)
                  </span>
                </div>
              ))}
              {unconvertedEntries.length > 0 && rates.status !== "loading" ? (
                <div style={{ fontSize: "12px", color: COLOR.warning }}>
                  לא נכללו בסיכום (אין שער חליפין): {unconvertedEntries.map(([ccy, amt]) => formatMoney(amt, ccy)).join(", ")}
                </div>
              ) : null}
              {rates.data?.asOf ? <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>המרה לפי שערים עדכניים ({formatRatesAsOf(rates.data.asOf)}), לא לפי השער ביום ההוצאה.</div> : null}
            </div>
          )}
        </ReportSection>

        {/* תקציב מול ביצוע */}
        <ReportSection
          title="תקציב מול ביצוע"
          editLabel={isActive ? "עריכת תקציב" : undefined}
          onEdit={isActive ? () => router.push("/wallet/reports") : undefined}
        >
          {!budget ? (
            <Empty>לא הוגדר תקציב לטיול הזה.</Empty>
          ) : budgetInBase == null ? (
            <Empty>{rates.status === "loading" ? "טוען שערי חליפין..." : `התקציב (${formatMoney(budget.amount, budget.currency)}) במטבע שאין לו שער חליפין — לא ניתן להשוות.`}</Empty>
          ) : (
            <BudgetRow budget={budgetInBase} spent={summary.total} currency={baseCurrency} />
          )}
        </ReportSection>

        <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>הופק ב-{fmtDate(today())} · Trip Master</div>
      </div>
    </ScreenShell>
  );
}

function ReportSection({ title, children, editLabel, onEdit, note }: { title: string; children: ReactNode; editLabel?: string; onEdit?: () => void; note?: string }) {
  return (
    <section>
      <Card>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: SPACE.sm, gap: SPACE.sm }}>
          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 800, color: COLOR.textPrimary }}>{title}</h2>
          {editLabel && onEdit ? <EditLink label={editLabel} onClick={onEdit} /> : null}
        </div>
        {children}
        {note ? (
          <div className="no-print" style={{ marginTop: SPACE.sm }}>
            <Badge tone="muted">{note}</Badge>
          </div>
        ) : null}
      </Card>
    </section>
  );
}

function EditLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="no-print"
      onClick={onClick}
      style={{ background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer", padding: "6px 0", minHeight: "32px", fontFamily: "inherit" }}
    >
      {label} ›
    </button>
  );
}

function BudgetRow({ budget, spent, currency }: { budget: number; spent: number; currency: string }) {
  const pct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
  const over = spent > budget;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12.5px", color: COLOR.textPrimary }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <span>תקציב</span>
        <span dir="ltr">{formatMoney(budget, currency)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <span>הוצאות בפועל</span>
        <span dir="ltr">{formatMoney(spent, currency)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, color: over ? COLOR.danger : COLOR.success }}>
        <span>{over ? "חריגה" : "נותר"}</span>
        <span dir="ltr">
          {formatMoney(Math.abs(budget - spent), currency)} ({pct}% נוצל)
        </span>
      </div>
      <div style={{ height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: over ? COLOR.danger : COLOR.success }} />
      </div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>{children}</div>;
}
function Th({ children }: { children: ReactNode }) {
  return <th style={{ textAlign: "start", fontWeight: 700, padding: "4px 4px" }}>{children}</th>;
}
function Td({ children }: { children: ReactNode }) {
  return <td style={{ padding: "6px 4px", verticalAlign: "top" }}>{children}</td>;
}
