import { describe, expect, it } from "vitest";
import {
  applyBalanceDeltas,
  conversionBalanceDeltas,
  depositBalanceDeltas,
  editBalanceDeltas,
  expenseBalanceDeltas,
  mergeBalanceDeltas,
  settlementBalanceDeltas,
  type CurrencyBalance,
  type Expense,
} from "../app/wallet-data";

const D = "2026-12-17";
type ExpenseEffect = Pick<Expense, "currency" | "amount" | "paymentMethod" | "paidBy">;

function bal(code: string, balance: number, spent = 0): CurrencyBalance {
  return { code, balance, spent, lastUpdated: "2026-01-01" };
}
/** מצב-היתרות אחרי שמירת הוצאה ואז עריכתה — כמו ב-saveExpense. */
function afterEdit(start: CurrencyBalance[], before: ExpenseEffect, after: ExpenseEffect) {
  const added = applyBalanceDeltas(start, expenseBalanceDeltas(before), D);
  return applyBalanceDeltas(added, editBalanceDeltas(expenseBalanceDeltas(before), expenseBalanceDeltas(after)), D);
}
/** מצב-היתרות אם ההוצאה הייתה נשמרת מלכתחילה עם הערכים החדשים. */
function direct(start: CurrencyBalance[], e: ExpenseEffect) {
  return applyBalanceDeltas(start, expenseBalanceDeltas(e), D);
}
const pick = (list: CurrencyBalance[]) => list.map(({ code, balance, spent }) => ({ code, balance, spent }));

describe("expenseBalanceDeltas", () => {
  it("cash paid by me: balance down, spent up", () => {
    expect(expenseBalanceDeltas({ currency: "JPY", amount: 1000, paymentMethod: "cash" })).toEqual([{ code: "JPY", balance: -1000, spent: 1000 }]);
  });
  it("credit paid by me: spent only", () => {
    expect(expenseBalanceDeltas({ currency: "JPY", amount: 1000, paymentMethod: "credit" })).toEqual([{ code: "JPY", balance: 0, spent: 1000 }]);
  });
  it("paid by a companion never touches my balances", () => {
    expect(expenseBalanceDeltas({ currency: "JPY", amount: 1000, paymentMethod: "cash", paidBy: "cmp_1" })).toEqual([]);
    expect(expenseBalanceDeltas({ currency: "JPY", amount: 1000, paymentMethod: "credit", paidBy: "cmp_1" }, -1)).toEqual([]);
  });
  it("sign -1 reverses exactly", () => {
    const e: ExpenseEffect = { currency: "USD", amount: 42.5, paymentMethod: "debit", paidBy: "me" };
    const start = [bal("USD", 100, 10)];
    const roundTrip = applyBalanceDeltas(applyBalanceDeltas(start, expenseBalanceDeltas(e), D), expenseBalanceDeltas(e, -1), D);
    expect(pick(roundTrip)).toEqual(pick(start));
  });
});

describe("editing an expense = reverse old effect + apply new", () => {
  const start = [bal("JPY", 10000, 0), bal("USD", 200, 0)];
  const cases: [string, ExpenseEffect, ExpenseEffect][] = [
    ["amount change (cash)", { currency: "JPY", amount: 1000, paymentMethod: "cash" }, { currency: "JPY", amount: 1500, paymentMethod: "cash" }],
    ["currency change", { currency: "JPY", amount: 1000, paymentMethod: "cash" }, { currency: "USD", amount: 7, paymentMethod: "cash" }],
    ["cash → credit", { currency: "JPY", amount: 1000, paymentMethod: "cash" }, { currency: "JPY", amount: 1000, paymentMethod: "credit" }],
    ["credit → cash + amount", { currency: "JPY", amount: 1000, paymentMethod: "credit" }, { currency: "JPY", amount: 800, paymentMethod: "cash" }],
    ["me → companion", { currency: "JPY", amount: 1000, paymentMethod: "cash" }, { currency: "JPY", amount: 1000, paymentMethod: "other", paidBy: "cmp_1" }],
    ["companion → me with new amount", { currency: "JPY", amount: 1000, paymentMethod: "other", paidBy: "cmp_1" }, { currency: "USD", amount: 9, paymentMethod: "credit", paidBy: "me" }],
    ["companion-paid amount change", { currency: "JPY", amount: 1000, paymentMethod: "other", paidBy: "cmp_1" }, { currency: "JPY", amount: 3000, paymentMethod: "other", paidBy: "cmp_1" }],
  ];
  for (const [name, before, after] of cases) {
    it(name, () => {
      expect(pick(afterEdit(start, before, after))).toEqual(pick(direct(start, after)));
    });
  }
  it("companion-paid amount change leaves balances untouched", () => {
    const res = afterEdit(start, { currency: "JPY", amount: 1000, paymentMethod: "cash", paidBy: "cmp_1" }, { currency: "JPY", amount: 5000, paymentMethod: "cash", paidBy: "cmp_1" });
    expect(res).toBe(start); // אין שינוי — אותו מערך בדיוק
  });
  it("unchanged effect produces no deltas", () => {
    const e: ExpenseEffect = { currency: "JPY", amount: 1000, paymentMethod: "cash" };
    expect(editBalanceDeltas(expenseBalanceDeltas(e), expenseBalanceDeltas({ ...e }))).toEqual([]);
  });
});

describe("depositBalanceDeltas", () => {
  it("pending cash: balance only; pending credit: spent only", () => {
    expect(depositBalanceDeltas({ currency: "EUR", amount: 100, paymentMethod: "cash", status: "pending" })).toEqual([{ code: "EUR", balance: -100, spent: 0 }]);
    expect(depositBalanceDeltas({ currency: "EUR", amount: 100, paymentMethod: "credit", status: "pending" })).toEqual([{ code: "EUR", balance: 0, spent: 100 }]);
  });
  it("returned deposit has no effect, so editing it never re-deducts", () => {
    const old = { currency: "EUR", amount: 100, paymentMethod: "cash" as const, status: "returned" as const };
    expect(editBalanceDeltas(depositBalanceDeltas(old), depositBalanceDeltas({ ...old, amount: 300 }))).toEqual([]);
  });
  it("editing a pending deposit applies only the difference", () => {
    const old = { currency: "EUR", amount: 100, paymentMethod: "cash" as const, status: "pending" as const };
    expect(editBalanceDeltas(depositBalanceDeltas(old), depositBalanceDeltas({ ...old, amount: 150 }))).toEqual([{ code: "EUR", balance: -50, spent: 0 }]);
  });
});

describe("conversionBalanceDeltas", () => {
  it("moves money between currencies and edits by difference", () => {
    const c = { fromCurrency: "USD", fromAmount: 100, toCurrency: "JPY", toAmount: 15000 };
    expect(conversionBalanceDeltas(c)).toEqual([
      { code: "USD", balance: -100, spent: 0 },
      { code: "JPY", balance: 15000, spent: 0 },
    ]);
    expect(editBalanceDeltas(conversionBalanceDeltas(c), conversionBalanceDeltas({ ...c, toAmount: 14800 }))).toEqual([{ code: "JPY", balance: -200, spent: 0 }]);
  });
});

describe("settlementBalanceDeltas", () => {
  const base = { amount: 50, currency: "ILS", walletAdjusted: true };
  it("I pay → cash down; I receive → cash up", () => {
    expect(settlementBalanceDeltas({ ...base, fromId: "me", toId: "cmp_1" })).toEqual([{ code: "ILS", balance: -50, spent: 0 }]);
    expect(settlementBalanceDeltas({ ...base, fromId: "cmp_1", toId: "me" })).toEqual([{ code: "ILS", balance: 50, spent: 0 }]);
  });
  it("no effect without walletAdjusted or when I'm not a party", () => {
    expect(settlementBalanceDeltas({ ...base, walletAdjusted: undefined, fromId: "me", toId: "cmp_1" })).toEqual([]);
    expect(settlementBalanceDeltas({ ...base, fromId: "cmp_1", toId: "cmp_2" })).toEqual([]);
  });
  it("editing direction reverses and re-applies; deleting reverses", () => {
    const old = { ...base, fromId: "me", toId: "cmp_1" };
    expect(editBalanceDeltas(settlementBalanceDeltas(old), settlementBalanceDeltas({ ...old, fromId: "cmp_1", toId: "me" }))).toEqual([{ code: "ILS", balance: 100, spent: 0 }]);
    expect(editBalanceDeltas(settlementBalanceDeltas(old), settlementBalanceDeltas({ ...old, walletAdjusted: undefined }))).toEqual([{ code: "ILS", balance: 50, spent: 0 }]);
    expect(settlementBalanceDeltas(old, -1)).toEqual([{ code: "ILS", balance: 50, spent: 0 }]);
  });
});

describe("applyBalanceDeltas / mergeBalanceDeltas", () => {
  it("adds a missing currency, never mutates the input", () => {
    const start = [bal("USD", 10)];
    const res = applyBalanceDeltas(start, [{ code: "EUR", balance: -5, spent: 5 }], D);
    expect(start).toEqual([bal("USD", 10)]);
    expect(res[1]).toEqual({ code: "EUR", balance: -5, spent: 5, lastUpdated: D });
  });
  it("spent never goes below 0", () => {
    expect(applyBalanceDeltas([bal("USD", 0, 3)], [{ code: "USD", balance: 0, spent: -10 }], D)[0]!.spent).toBe(0);
  });
  it("merges by currency and drops zero deltas", () => {
    expect(mergeBalanceDeltas([
      { code: "USD", balance: 1, spent: 0 },
      { code: "USD", balance: -1, spent: 0 },
      { code: "EUR", balance: 2, spent: 1 },
    ])).toEqual([{ code: "EUR", balance: 2, spent: 1 }]);
  });
});
