"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, PrimaryButton, COLOR, SPACE, ChevronIcon } from "../design-system";
import { FlagIcon, COUNTRY_BY_CODE } from "../country-currency-data";
import { DonutChart } from "../donut-chart";
import { allTrips, readTripSnapshot, disambiguatedTripName, type DemoTrip } from "../trips-data";
import { formatMoney, categoryColor, today } from "../wallet-data";
import { getDemoCurrencyRatesAction, type DemoCurrencyResult } from "../actions";
import { computeLifetimeStats, makeConverter, type StatsTripInput } from "../trip-stats";
import { isSharedExpense } from "../split-logic";

/**
 * סטטיסטיקות על פני כל הטיולים (הועבר מ-apps/web/app/(app)/stats). כל
 * מספר כאן נגזר מנתונים שהמשתמש הזין בעצמו (טיולים/תחנות/הוצאות) — אין
 * ערך קבוע בקוד; כל שורה מובילה למסך שבו עורכים את הנתון-המקור. הוצאות
 * מומרות לשקלים לפי שערים עדכניים (אותו מקור כמו בארנק), כי לכל טיול יכול
 * להיות מטבע-בסיס אחר ואי אפשר לסכם בלי מכנה משותף.
 */

const DISPLAY_CURRENCY = "ILS";
const TOP_CATEGORIES = 6;

export default function StatsScreen() {
  const router = useRouter();
  const [trips, setTrips] = useState<DemoTrip[] | null>(null);
  const [inputs, setInputs] = useState<StatsTripInput[]>([]);
  const [rates, setRates] = useState<{ status: "loading" | "success" | "error"; data: DemoCurrencyResult | null }>({ status: "loading", data: null });

  useEffect(() => {
    const list = allTrips();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setTrips(list);
    setInputs(
      list.map((t) => {
        const snap = readTripSnapshot(t.id);
        return { id: t.id, name: t.name, countryCode: t.countryCode, startDate: t.startDate, endDate: t.endDate, stopCountryCodes: snap.stops.map((s) => s.countryCode), expenses: snap.expenses };
      }),
    );
  }, []);

  useEffect(() => {
    getDemoCurrencyRatesAction()
      .then((res) => setRates({ status: res ? "success" : "error", data: res }))
      .catch(() => setRates({ status: "error", data: null }));
  }, []);

  if (trips === null) return null;

  if (trips.length === 0) {
    return (
      <ScreenShell>
        <ScreenHeader title="סטטיסטיקות" subtitle="סיכום על פני כל הטיולים שלך" />
        <Card style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.md }}>
          <div style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>אין עדיין טיולים</div>
          <div style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>הסטטיסטיקות יופיעו כאן אחרי שתיצרו טיול ראשון ותתחילו לרשום בו תחנות והוצאות.</div>
          <PrimaryButton onClick={() => router.push("/trips/new")}>יצירת טיול</PrimaryButton>
        </Card>
      </ScreenShell>
    );
  }

  const stats = computeLifetimeStats(inputs, DISPLAY_CURRENCY, makeConverter(rates.data?.ratesToILS ?? null), today());
  const top = stats.topCategories.slice(0, TOP_CATEGORIES);
  const rest = stats.topCategories.slice(TOP_CATEGORIES).reduce((sum, c) => sum + c.amount, 0);
  const chartRows = [...top.map((c) => ({ label: c.category, value: c.amount, color: categoryColor(c.category, {}) })), ...(rest > 0 ? [{ label: "שאר הקטגוריות", value: rest, color: COLOR.textSecondary }] : [])];
  const unconverted = Object.entries(stats.unconverted);
  const tripById = new Map(trips.map((t) => [t.id, t]));

  return (
    <ScreenShell>
      <ScreenHeader title="סטטיסטיקות" subtitle="סיכום על פני כל הטיולים שלך" />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: SPACE.sm }}>
        <StatTile label="טיולים" value={String(stats.tripsCount)} hint={stats.startedTripsCount < stats.tripsCount ? `${stats.tripsCount - stats.startedTripsCount} עתידיים` : undefined} onClick={() => router.push("/trips")} />
        <StatTile label="מדינות שביקרת בהן" value={String(stats.visitedCountryCodes.length)} hint={stats.plannedCountryCodes.length > 0 ? `+${stats.plannedCountryCodes.length} מתוכננות` : undefined} />
        <StatTile label="ימי טיול עד היום" value={String(stats.daysTravelled)} hint={stats.daysPlanned > 0 ? `+${stats.daysPlanned} ימים מתוכננים` : undefined} />
        <StatTile label="סה״כ הוצאות" value={rates.status === "loading" ? "..." : formatMoney(stats.totalSpent, DISPLAY_CURRENCY)} hint={inputs.some((t) => t.expenses.some(isSharedExpense)) ? "החלק שלי בהוצאות משותפות" : undefined} ltr />
      </div>

      {stats.visitedCountryCodes.length + stats.plannedCountryCodes.length > 0 ? (
        <Card>
          <SectionTitle>מדינות</SectionTitle>
          <div style={{ display: "flex", flexWrap: "wrap", gap: SPACE.sm }}>
            {stats.visitedCountryCodes.map((c) => (
              <CountryChip key={c} code={c} />
            ))}
            {stats.plannedCountryCodes.map((c) => (
              <CountryChip key={c} code={c} planned />
            ))}
          </div>
          <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: SPACE.sm }}>לפי יעד הטיול ומדינות התחנות במסלול. מדינות מטיולים עתידיים מסומנות כמתוכננות.</div>
        </Card>
      ) : null}

      <Card>
        <SectionTitle>הוצאות לפי טיול</SectionTitle>
        {rates.status === "error" ? <Note warn>לא ניתן לטעון שערי חליפין — מוצגות רק הוצאות בשקלים.</Note> : null}
        <div style={{ display: "flex", flexDirection: "column" }}>
          {stats.spendByTrip.map((s, i) => {
            const t = tripById.get(s.tripId);
            return (
              <button
                key={s.tripId}
                type="button"
                onClick={() => router.push(`/trips/${s.tripId}/report`)}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, padding: "10px 0", background: "transparent", border: "none", borderTop: i === 0 ? "none" : `1px solid ${COLOR.border}`, cursor: "pointer", fontFamily: "inherit", minHeight: "44px", textAlign: "start" }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
                  {t ? <FlagIcon countryCode={t.countryCode} size={18} /> : null}
                  <span style={{ fontSize: "13px", fontWeight: 600, color: COLOR.textPrimary }}>{t ? disambiguatedTripName(t, trips) : s.name}</span>
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
                  <span style={{ fontSize: "12.5px", fontWeight: 700, color: s.expenseCount === 0 ? COLOR.textSecondary : COLOR.textPrimary }} dir={s.expenseCount === 0 ? undefined : "ltr"}>
                    {s.expenseCount === 0 ? "אין הוצאות" : `${formatMoney(s.total, DISPLAY_CURRENCY)}${s.hasUnconverted ? " *" : ""}`}
                  </span>
                  <ChevronIcon />
                </span>
              </button>
            );
          })}
        </div>
        {unconverted.length > 0 && rates.status !== "loading" ? <Note warn>* חלק מההוצאות לא נכללו (אין שער חליפין): {unconverted.map(([ccy, amt]) => formatMoney(amt, ccy)).join(", ")}</Note> : null}
        {rates.data?.asOf ? <Note>המרה לשקלים לפי שערים עדכניים ({rates.data.asOf}), לא לפי השער ביום ההוצאה. לחיצה על טיול פותחת את הדוח שלו.</Note> : null}
      </Card>

      <Card>
        <SectionTitle>קטגוריות ההוצאה המובילות</SectionTitle>
        {chartRows.length === 0 ? (
          <div style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>{rates.status === "loading" ? "טוען שערי חליפין..." : "אין עדיין הוצאות רשומות באף טיול."}</div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: SPACE.lg }}>
            <div role="img" aria-label="גרף התפלגות הוצאות לפי קטגוריה" style={{ flexShrink: 0 }}>
              <DonutChart segments={chartRows.map((r) => ({ color: r.color, value: r.value }))} size={120} strokeWidth={20} />
            </div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "6px", flex: 1, minWidth: 0 }}>
              {chartRows.map((r) => (
                <li key={r.label} style={{ display: "flex", justifyContent: "space-between", gap: SPACE.sm, fontSize: "12px" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px", color: COLOR.textPrimary, minWidth: 0 }}>
                    <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", background: r.color, flexShrink: 0 }} />
                    {r.label}
                  </span>
                  <span style={{ color: COLOR.textPrimary, fontWeight: 700 }}>{stats.totalSpent > 0 ? Math.round((r.value / stats.totalSpent) * 100) : 0}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </ScreenShell>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 style={{ margin: `0 0 ${SPACE.sm}px`, fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>{children}</h2>;
}

function Note({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return <div style={{ fontSize: "11px", color: warn ? COLOR.warning : COLOR.textSecondary, marginTop: SPACE.sm }}>{children}</div>;
}

function StatTile({ label, value, hint, onClick, ltr }: { label: string; value: string; hint?: string; onClick?: () => void; ltr?: boolean }) {
  return (
    <Card onClick={onClick} style={{ display: "flex", flexDirection: "column", gap: "2px", padding: SPACE.md }}>
      <span style={{ fontSize: "11.5px", color: COLOR.textSecondary }}>{label}</span>
      <span style={{ fontSize: "20px", fontWeight: 800, color: COLOR.textPrimary }} dir={ltr ? "ltr" : undefined}>
        {value}
      </span>
      {hint ? <span style={{ fontSize: "11px", color: COLOR.textSecondary }}>{hint}</span> : null}
    </Card>
  );
}

function CountryChip({ code, planned }: { code: string; planned?: boolean }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", padding: "4px 10px", borderRadius: "999px", background: planned ? "transparent" : COLOR.cardElevated, border: `1px ${planned ? "dashed" : "solid"} ${COLOR.border}`, fontSize: "12px", color: planned ? COLOR.textSecondary : COLOR.textPrimary }}>
      <FlagIcon countryCode={code} size={14} />
      {COUNTRY_BY_CODE[code]?.nameHe ?? code}
      {planned ? " (מתוכנן)" : null}
    </span>
  );
}
