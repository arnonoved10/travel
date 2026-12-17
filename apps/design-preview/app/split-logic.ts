/**
 * לוגיקת חלוקת-הוצאות וסגירת-חשבונות בין שותפי-טיול — טהורה לגמרי (בלי
 * React, בלי localStorage, בלי imports), כדי שתהיה ניתנת לבדיקה ישירה
 * (ר' tests/split-logic.test.ts) ולשימוש חוזר גם כשיעבור האחסון ל-DB חיצוני.
 *
 * מוסכמות:
 * - "me" (ME_ID) = המשתמש עצמו, משתתף מובלע שאינו נשמר ברשימת-השותפים.
 * - net חיובי = מגיע לאדם הזה (שילם יותר מחלקו); שלילי = הוא חייב.
 * - חישובי-כסף נעשים במאיות (סנטים/אגורות) שלמים, כדי שסכום-החלקים יהיה
 *   תמיד שווה בדיוק לסכום ההוצאה ולא ייווצרו "שאריות" של 0.01 מעיגול.
 */

export const ME_ID = "me";

export type SplitMode = "equal" | "custom";

export interface SplitExpenseInput {
  /** לא נדרש לחישוב — רק לזיהוי בתוצאות/תצוגה. */
  id?: string;
  amount: number;
  currency: string;
  /** מי שילם בפועל — ME_ID או מזהה-שותף. חסר = "אני" (תאימות לאחור). */
  paidBy?: string;
  /** בין מי מתחלקת ההוצאה. חסר/ריק = הוצאה אישית שלי, לא משותפת. */
  splitWith?: string[];
  splitMode?: SplitMode;
  /** סכום לכל משתתף, במטבע ההוצאה — רק כש-splitMode === "custom". */
  splitAmounts?: Record<string, number>;
}

export interface SettlementInput {
  fromId: string;
  toId: string;
  amount: number;
  currency: string;
}

export interface Transfer {
  fromId: string;
  toId: string;
  /** במטבע-הבסיס, מעוגל ל-2 ספרות. */
  amount: number;
}

export interface BalancesResult {
  /** יתרה נטו לכל משתתף, במטבע-הבסיס, מעוגלת ל-2 ספרות. */
  net: Record<string, number>;
  /** מטבעות שלא נמצא להם שער-המרה — ההוצאות/ההחזרים בהם לא נכללו. */
  unconvertedCurrencies: string[];
  /** כמה הוצאות משותפות נכללו בפועל בחישוב. */
  includedExpenseCount: number;
}

function toCents(amount: number): number {
  return Math.round(amount * 100);
}
function fromCents(cents: number): number {
  return cents / 100;
}

export function payerOf(expense: Pick<SplitExpenseInput, "paidBy">): string {
  return expense.paidBy || ME_ID;
}

/** הוצאה "משותפת" = יש לפחות משתתף אחד בחלוקה, והיא לא רק "אני שילמתי
 * על עצמי" (שאין לה שום השפעה על חובות). */
export function isSharedExpense(expense: SplitExpenseInput): boolean {
  const participants = uniqueParticipants(expense.splitWith);
  if (participants.length === 0) return false;
  return !(participants.length === 1 && participants[0] === payerOf(expense));
}

function uniqueParticipants(ids: string[] | undefined): string[] {
  return Array.from(new Set((ids ?? []).filter((id) => typeof id === "string" && id.length > 0)));
}

/** מחלק סכום (בסנטים) שווה בשווה; השארית מחולקת סנט-סנט למשתתפים
 * הראשונים לפי הסדר, כך שסכום-החלקים שווה בדיוק לסכום. */
export function splitEqualCents(totalCents: number, participantIds: string[]): Record<string, number> {
  const result: Record<string, number> = {};
  const n = participantIds.length;
  if (n === 0) return result;
  const sign = totalCents < 0 ? -1 : 1;
  const abs = Math.abs(totalCents);
  const base = Math.floor(abs / n);
  let remainder = abs - base * n;
  for (const id of participantIds) {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    result[id] = sign * (base + extra);
  }
  return result;
}

/** ההפרש (במטבע ההוצאה) בין סכום-ההוצאה לסכום החלקים המותאמים — 0 אם
 * החלוקה מאוזנת. חיובי = נשאר סכום שלא חולק; שלילי = חולק יותר מדי. */
export function customSplitDifference(amount: number, splitAmounts: Record<string, number>, participantIds: string[]): number {
  const total = participantIds.reduce((sum, id) => sum + toCents(splitAmounts[id] ?? 0), 0);
  return fromCents(toCents(amount) - total);
}

/** החלק של כל משתתף בהוצאה, במטבע ההוצאה. null אם ההוצאה לא משותפת או
 * שהחלוקה המותאמת לא מסתכמת לסכום ההוצאה (לא מנחשים — מדלגים). */
export function expenseShares(expense: SplitExpenseInput): Record<string, number> | null {
  if (!isSharedExpense(expense)) return null;
  const participants = uniqueParticipants(expense.splitWith);
  const totalCents = toCents(expense.amount);
  if (expense.splitMode === "custom") {
    const amounts = expense.splitAmounts ?? {};
    if (customSplitDifference(expense.amount, amounts, participants) !== 0) return null;
    const shares: Record<string, number> = {};
    for (const id of participants) shares[id] = amounts[id] ?? 0;
    return shares;
  }
  const cents = splitEqualCents(totalCents, participants);
  const shares: Record<string, number> = {};
  for (const id of participants) shares[id] = fromCents(cents[id] ?? 0);
  return shares;
}

/** "החלק שלי" בהוצאה, במטבע ההוצאה — הבסיס לכל סיכומי "הוצאתי" (דוחות,
 * תקציב, סטטיסטיקות): הוצאה לא-משותפת = כל הסכום (גם אם נרשם עליה משלם
 * אחר בלי חלוקה = שולמה עבורי); הוצאה משותפת = החלק שלי, לא משנה מי שילם.
 * חלוקה מותאמת שלא מסתכמת לסכום (נתון לא-תקין) — הסכום שהוזן לי במפורש,
 * או חלק שווה אם לא הוזן; כך הסיכום לא מאבד את ההוצאה בשקט. */
export function myShareOf(expense: SplitExpenseInput): number {
  if (!isSharedExpense(expense)) return expense.amount;
  const shares = expenseShares(expense);
  if (shares) return shares[ME_ID] ?? 0;
  const participants = uniqueParticipants(expense.splitWith);
  if (!participants.includes(ME_ID)) return 0;
  const explicit = expense.splitAmounts?.[ME_ID];
  if (typeof explicit === "number" && Number.isFinite(explicit)) return explicit;
  return fromCents(splitEqualCents(toCents(expense.amount), participants)[ME_ID] ?? 0);
}

/** האם אני שילמתי בפועל — הבסיס ליתרות הארנק/מזומן/כרטיס (כסף שיצא ממני). */
export function isPaidByMe(expense: Pick<SplitExpenseInput, "paidBy">): boolean {
  return payerOf(expense) === ME_ID;
}

/** הוצאה משותפת שלא ניתן לחשב את חלוקתה (חלוקה מותאמת שלא מסתכמת לסכום)
 * — לא נכללת ביתרות "מי חייב למי" ויש להציג עליה אזהרה. */
export function hasInvalidSplit(expense: SplitExpenseInput): boolean {
  return isSharedExpense(expense) && expenseShares(expense) === null;
}

/** מתאים חלוקה מותאמת לסכום חדש, ביחס לחלקים הקיימים, מדויק לסנט: כל
 * חלק מעוגל כלפי מטה והשארית (סנטים) הולכת לחלק הגדול ביותר. אם כל
 * החלקים 0 — חלוקה שווה. */
export function scaleSplitAmounts(amounts: Record<string, number>, participantIds: string[], newTotal: number): Record<string, number> {
  const participants = uniqueParticipants(participantIds);
  const result: Record<string, number> = {};
  if (participants.length === 0) return result;
  const totalCents = toCents(newTotal);
  const oldCents = participants.map((id) => Math.max(0, toCents(amounts[id] ?? 0)));
  const oldTotal = oldCents.reduce((a, b) => a + b, 0);
  if (oldTotal === 0) {
    const eq = splitEqualCents(totalCents, participants);
    for (const id of participants) result[id] = fromCents(eq[id] ?? 0);
    return result;
  }
  const scaled = oldCents.map((c) => Math.floor((c * totalCents) / oldTotal));
  let largest = 0;
  for (let i = 1; i < oldCents.length; i++) if (oldCents[i]! > oldCents[largest]!) largest = i;
  scaled[largest] = scaled[largest]! + (totalCents - scaled.reduce((a, b) => a + b, 0));
  participants.forEach((id, i) => (result[id] = fromCents(scaled[i]!)));
  return result;
}

/** המרה למטבע-הבסיס לפי שערים-לשקל (ILS תמיד 1). null אם חסר שער. */
export function convertWithRates(amount: number, from: string, to: string, rateToILS: Record<string, number>): number | null {
  if (from === to) return amount;
  const f = from === "ILS" ? 1 : rateToILS[from];
  const t = to === "ILS" ? 1 : rateToILS[to];
  if (f == null || t == null || !(t > 0)) return null;
  return (amount * f) / t;
}

/**
 * יתרות נטו לכל משתתף במטבע-הבסיס: מי ששילם מקבל זיכוי בגובה כל ההוצאה,
 * כל משתתף מחויב בחלקו; החזר (settlement) מ-A ל-B מזכה את A ומחייב את B.
 * משתתפים שאינם ב-participantIds (למשל שותף שנמחק) עדיין נספרים, כדי
 * שסכום-היתרות יישאר אפס — הקורא מחליט איך להציג אותם.
 */
export function computeBalances(params: {
  participantIds: string[];
  expenses: SplitExpenseInput[];
  settlements: SettlementInput[];
  baseCurrency: string;
  rateToILS: Record<string, number>;
}): BalancesResult {
  const { participantIds, expenses, settlements, baseCurrency, rateToILS } = params;
  const netCents = new Map<string, number>();
  for (const id of participantIds) netCents.set(id, 0);
  const add = (id: string, cents: number) => netCents.set(id, (netCents.get(id) ?? 0) + cents);
  const unconverted = new Set<string>();
  let included = 0;

  for (const expense of expenses) {
    const shares = expenseShares(expense);
    if (!shares) continue;
    const rate = convertWithRates(1, expense.currency, baseCurrency, rateToILS);
    if (rate == null) {
      unconverted.add(expense.currency);
      continue;
    }
    // ממירים כל חלק בנפרד, ואת חלק-המשלם מגזרים מסכום-החלקים המומרים —
    // כדי שההוצאה תתקזז לאפס בדיוק גם אחרי עיגול.
    let totalCents = 0;
    for (const [id, share] of Object.entries(shares)) {
      const cents = toCents(share * rate);
      totalCents += cents;
      add(id, -cents);
    }
    add(payerOf(expense), totalCents);
    included++;
  }

  for (const s of settlements) {
    if (!(s.amount > 0) || s.fromId === s.toId) continue;
    const converted = convertWithRates(s.amount, s.currency, baseCurrency, rateToILS);
    if (converted == null) {
      unconverted.add(s.currency);
      continue;
    }
    const cents = toCents(converted);
    add(s.fromId, cents);
    add(s.toId, -cents);
  }

  const net: Record<string, number> = {};
  for (const [id, cents] of netCents) net[id] = fromCents(cents);
  return { net, unconvertedCurrencies: Array.from(unconverted).sort(), includedExpenseCount: included };
}

/**
 * מספר מינימלי (בקירוב — אלגוריתם חמדני סטנדרטי) של העברות שמאפסות את
 * כל היתרות: בכל צעד החייב הגדול ביותר משלם לנושה הגדול ביותר. יתרות
 * מתחת לסנט אחד מתעלמים מהן. סדר-שוויון יציב לפי המזהה, לתוצאה דטרמיניסטית.
 */
export function suggestTransfers(net: Record<string, number>): Transfer[] {
  const debtors: { id: string; cents: number }[] = [];
  const creditors: { id: string; cents: number }[] = [];
  for (const [id, amount] of Object.entries(net)) {
    const cents = toCents(amount);
    if (cents < 0) debtors.push({ id, cents: -cents });
    else if (cents > 0) creditors.push({ id, cents });
  }
  const byAmountDesc = (a: { id: string; cents: number }, b: { id: string; cents: number }) => b.cents - a.cents || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const transfers: Transfer[] = [];
  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort(byAmountDesc);
    creditors.sort(byAmountDesc);
    const debtor = debtors[0]!;
    const creditor = creditors[0]!;
    const cents = Math.min(debtor.cents, creditor.cents);
    transfers.push({ fromId: debtor.id, toId: creditor.id, amount: fromCents(cents) });
    debtor.cents -= cents;
    creditor.cents -= cents;
    if (debtor.cents === 0) debtors.shift();
    if (creditor.cents === 0) creditors.shift();
  }
  return transfers;
}
