import type { TripActivity, TripStop } from "./trip-content";
import type { Expense } from "./wallet-data";
import { myShareOf } from "./split-logic";

/** הוצאה כפי שהסיכומים צריכים אותה — שדות-החלוקה אופציונליים (הוצאה בלעדיהם
 * = כולה שלי). */
export type SummarizableExpense = Pick<Expense, "amount" | "currency" | "category"> & Partial<Pick<Expense, "paidBy" | "splitWith" | "splitMode" | "splitAmounts">>;

/**
 * חישובים טהורים (בלי React ובלי localStorage) לשלושה פיצ'רים שהועברו
 * מהאפליקציה הישנה (apps/web): דוח-טיול, מסך סטטיסטיקות ושכפול-טיול.
 * כל הקריאה/כתיבה ל-localStorage נשארת ב-trips-data.ts — כאן רק לוגיקה,
 * כדי שתהיה ניתנת לבדיקת-יחידה (trip-stats.test.ts).
 *
 * תאריכים: תמיד מחרוזות "YYYY-MM-DD", ואריתמטיקה ב-UTC בלבד (Date.UTC +
 * setUTCDate, כמו addDaysStr ב-trips/[id]/plan/page.tsx) — כדי שמעבר-שעון
 * או אזור-זמן של המכשיר לא יזיזו יום.
 */

// ============================== תאריכים ==============================

function parseISODateUTC(dateISO: string): number {
  const [y, m, d] = dateISO.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

export function addDaysISO(dateISO: string, n: number): string {
  const date = new Date(parseISODateUTC(dateISO));
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** הפרש בימים שלמים (b - a). */
export function diffDaysISO(a: string, b: string): number {
  return Math.round((parseISODateUTC(b) - parseISODateUTC(a)) / 86400000);
}

/** כל התאריכים בטווח [start, end] כולל. ריק אם end < start. */
export function datesInRange(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const total = diffDaysISO(startDate, endDate);
  for (let i = 0; i <= total; i++) out.push(addDaysISO(startDate, i));
  return out;
}

// ============================== שכפול טיול ==============================

export interface ShiftedTripContent {
  stops: TripStop[];
  activities: Record<string, TripActivity[]>;
}

/** מזיזה את כל התחנות והפעילויות של טיול ב-offsetDays ימים, עם מזהים
 * חדשים (makeId) — כדי שהעותק יהיה עצמאי לגמרי מהמקור (עריכה בעותק לא
 * תיגע במקור). שדות-סטטוס של תחנה ("בוצע"/"מאושר") לא מועתקים: הם
 * מתארים את הטיול המקורי, לא את העותק העתידי. סדר-ביקור (order) נשמר. */
export function shiftTripContent(
  stops: TripStop[],
  activities: Record<string, TripActivity[]>,
  offsetDays: number,
  makeId: (prefix: string) => string,
): ShiftedTripContent {
  const newStops = stops.map((s) => {
    const { status: _status, ...rest } = s;
    return { ...rest, id: makeId("stop"), startDate: addDaysISO(s.startDate, offsetDays), endDate: addDaysISO(s.endDate, offsetDays) };
  });
  const newActivities: Record<string, TripActivity[]> = {};
  for (const [date, list] of Object.entries(activities)) {
    if (!list?.length) continue;
    newActivities[addDaysISO(date, offsetDays)] = list.map((a) => ({ ...a, id: makeId("act") }));
  }
  return { stops: newStops, activities: newActivities };
}

/** כמה תחנות/ימי-פעילות של העותק נופלים מחוץ לטווח-התאריכים החדש — כדי
 * להזהיר את המשתמש (הם עדיין מועתקים, לא נמחקים בשקט). */
export function countOutOfRange(content: ShiftedTripContent, startDate: string, endDate: string): { stops: number; activityDays: number } {
  return {
    stops: content.stops.filter((s) => s.startDate < startDate || s.endDate > endDate).length,
    activityDays: Object.keys(content.activities).filter((d) => d < startDate || d > endDate).length,
  };
}

// ============================== המרת מטבע ==============================

export type Converter = (amount: number, from: string, to: string) => number | null;

/** ממיר לפי טבלת שערים-לשקל (אותו מבנה כמו DemoCurrencyResult.ratesToILS
 * ו-convertAmount ב-wallet-store.ts). null כשאין שער לאחד המטבעות. */
export function makeConverter(ratesToILS: Record<string, number> | null): Converter {
  const rate = (code: string) => (code === "ILS" ? 1 : (ratesToILS?.[code] ?? null));
  return (amount, from, to) => {
    if (from === to) return amount;
    const f = rate(from);
    const t = rate(to);
    if (f == null || t == null) return null;
    return (amount * f) / t;
  };
}

// ============================== סיכום הוצאות ==============================

export interface CategoryTotal {
  category: string;
  amount: number;
}

export interface ExpenseSummary {
  currency: string;
  total: number;
  byCategory: CategoryTotal[];
  /** סכומים שלא הומרו (אין שער-חליפין למטבע) — לפי מטבע מקורי, לא נעלמים
   * ולא נספרים כ-0 בשקט. */
  unconverted: Record<string, number>;
  expenseCount: number;
}

/** "הוצאתי" = החלק שלי (myShareOf, ר' split-logic.ts): הוצאה משותפת נספרת
 * רק בחלקי, לא משנה מי שילם; משותפת שאיני חלק ממנה לא נספרת כלל. */
export function summarizeExpenses(expenses: SummarizableExpense[], currency: string, convert: Converter): ExpenseSummary {
  const byCat = new Map<string, number>();
  const unconverted: Record<string, number> = {};
  let total = 0;
  let count = 0;
  for (const e of expenses) {
    const mine = myShareOf(e);
    if (mine === 0 && (e.splitWith?.length ?? 0) > 0) continue;
    count++;
    const v = convert(mine, e.currency, currency);
    if (v == null) {
      unconverted[e.currency] = (unconverted[e.currency] ?? 0) + mine;
      continue;
    }
    total += v;
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + v);
  }
  const byCategory = Array.from(byCat.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
  return { currency, total, byCategory, unconverted, expenseCount: count };
}

// ============================== סטטיסטיקות על פני כל הטיולים ==============================

export interface StatsTripInput {
  id: string;
  name: string;
  countryCode: string;
  startDate: string;
  endDate: string;
  stopCountryCodes: string[];
  expenses: SummarizableExpense[];
}

export interface TripSpend {
  tripId: string;
  name: string;
  total: number;
  expenseCount: number;
  hasUnconverted: boolean;
}

export interface LifetimeStats {
  tripsCount: number;
  /** טיולים שכבר התחילו (startDate <= היום). */
  startedTripsCount: number;
  /** מדינות שבהן כבר היית (מטיולים שהתחילו) — יעד-הטיול + מדינות התחנות. */
  visitedCountryCodes: string[];
  /** מדינות מתוכננות בלבד (מטיולים עתידיים) שעוד לא ביקרת בהן. */
  plannedCountryCodes: string[];
  /** ימי-נסיעה בפועל עד היום (כולל), לא כולל ימים עתידיים. */
  daysTravelled: number;
  /** סך ימי-הטיול המתוכננים שעוד לא הגיעו. */
  daysPlanned: number;
  currency: string;
  totalSpent: number;
  spendByTrip: TripSpend[];
  topCategories: CategoryTotal[];
  unconverted: Record<string, number>;
}

export function computeLifetimeStats(trips: StatsTripInput[], currency: string, convert: Converter, referenceDate: string): LifetimeStats {
  const visited = new Set<string>();
  const planned = new Set<string>();
  let daysTravelled = 0;
  let daysPlanned = 0;
  let startedTripsCount = 0;
  const allExpenses: StatsTripInput["expenses"] = [];
  const spendByTrip: TripSpend[] = [];

  for (const t of trips) {
    const countries = [t.countryCode, ...t.stopCountryCodes].filter((c) => !!c);
    const totalDays = Math.max(0, diffDaysISO(t.startDate, t.endDate) + 1);
    if (t.startDate <= referenceDate) {
      startedTripsCount += 1;
      countries.forEach((c) => visited.add(c));
      const lastCounted = t.endDate < referenceDate ? t.endDate : referenceDate;
      const done = Math.max(0, diffDaysISO(t.startDate, lastCounted) + 1);
      daysTravelled += done;
      daysPlanned += totalDays - done;
    } else {
      countries.forEach((c) => planned.add(c));
      daysPlanned += totalDays;
    }
    const s = summarizeExpenses(t.expenses, currency, convert);
    spendByTrip.push({ tripId: t.id, name: t.name, total: s.total, expenseCount: s.expenseCount, hasUnconverted: Object.keys(s.unconverted).length > 0 });
    allExpenses.push(...t.expenses);
  }

  const overall = summarizeExpenses(allExpenses, currency, convert);
  return {
    tripsCount: trips.length,
    startedTripsCount,
    visitedCountryCodes: Array.from(visited).sort(),
    plannedCountryCodes: Array.from(planned).filter((c) => !visited.has(c)).sort(),
    daysTravelled,
    daysPlanned,
    currency,
    totalSpent: overall.total,
    spendByTrip: spendByTrip.sort((a, b) => b.total - a.total),
    topCategories: overall.byCategory,
    unconverted: overall.unconverted,
  };
}
