// בדיקות-יחידה ל-app/split-logic.ts (טהור — בלי React/localStorage).
import { describe, expect, it } from "vitest";
import { ME_ID, isSharedExpense, expenseShares, splitEqualCents, computeBalances, suggestTransfers, customSplitDifference, myShareOf, isPaidByMe, hasInvalidSplit, scaleSplitAmounts, type SplitExpenseInput } from "../app/split-logic";
import { summarizeExpenses, makeConverter } from "../app/trip-stats";
import { buildExpenseReportCSV, type Expense } from "../app/wallet-data";

const RATES = { USD: 3.7, EUR: 4.0 };

describe("expense shares", () => {
  it("expense without split fields is personal (backward compatible)", () => {
    const e: SplitExpenseInput = { id: "e1", amount: 100, currency: "ILS" };
    expect(isSharedExpense(e)).toBe(false);
    expect(expenseShares(e)).toBeNull();
    expect(myShareOf(e)).toBe(100);
  });

  it("paid by me for me only is not shared", () => {
    expect(isSharedExpense({ id: "e", amount: 10, currency: "ILS", splitWith: [ME_ID] })).toBe(false);
  });

  it("equal split distributes remainder cents and sums exactly", () => {
    expect(splitEqualCents(1000, ["a", "b", "c"])).toEqual({ a: 334, b: 333, c: 333 });
    const shares = expenseShares({ id: "e", amount: 10, currency: "ILS", splitWith: ["a", "b", "c"] })!;
    expect(Object.values(shares).reduce((s, v) => s + v, 0)).toBe(10);
  });

  it("custom split must sum to the amount, otherwise it is excluded", () => {
    expect(customSplitDifference(100, { me: 60, a: 30 }, ["me", "a"])).toBe(10);
    expect(expenseShares({ id: "e", amount: 100, currency: "ILS", splitWith: ["me", "a"], splitMode: "custom", splitAmounts: { me: 60, a: 30 } })).toBeNull();
    expect(expenseShares({ id: "e", amount: 100, currency: "ILS", splitWith: ["me", "a"], splitMode: "custom", splitAmounts: { me: 70, a: 30 } })).toEqual({ me: 70, a: 30 });
  });
});

describe("computeBalances", () => {
  it("I paid 90 split by 3 -> each companion owes 30", () => {
    const r = computeBalances({ participantIds: [ME_ID, "a", "b"], expenses: [{ id: "e", amount: 90, currency: "ILS", splitWith: [ME_ID, "a", "b"] }], settlements: [], baseCurrency: "ILS", rateToILS: RATES });
    expect(r.net).toEqual({ me: 60, a: -30, b: -30 });
    expect(r.includedExpenseCount).toBe(1);
  });

  it("converts to the base currency and reports currencies without a rate", () => {
    const r = computeBalances({
      participantIds: [ME_ID, "a"],
      expenses: [
        { id: "e1", amount: 100, currency: "USD", paidBy: "a", splitWith: [ME_ID, "a"] },
        { id: "e2", amount: 50, currency: "XYZ", splitWith: [ME_ID, "a"] },
      ],
      settlements: [],
      baseCurrency: "ILS",
      rateToILS: RATES,
    });
    expect(r.net).toEqual({ me: -185, a: 185 });
    expect(r.unconvertedCurrencies).toEqual(["XYZ"]);
  });

  it("a recorded settlement reduces the debt", () => {
    const r = computeBalances({
      participantIds: [ME_ID, "a"],
      expenses: [{ id: "e", amount: 100, currency: "ILS", splitWith: [ME_ID, "a"] }],
      settlements: [{ fromId: "a", toId: ME_ID, amount: 50, currency: "ILS" }],
      baseCurrency: "ILS",
      rateToILS: RATES,
    });
    expect(r.net).toEqual({ me: 0, a: 0 });
    expect(suggestTransfers(r.net)).toEqual([]);
  });

  it("net balances always sum to zero after rounding", () => {
    const r = computeBalances({
      participantIds: [ME_ID, "a", "b"],
      expenses: [
        { id: "1", amount: 33.33, currency: "EUR", paidBy: "b", splitWith: [ME_ID, "a", "b"] },
        { id: "2", amount: 17.01, currency: "USD", splitWith: ["a", "b"] },
      ],
      settlements: [],
      baseCurrency: "USD",
      rateToILS: RATES,
    });
    expect(Object.values(r.net).reduce((s, v) => s + Math.round(v * 100), 0)).toBe(0);
  });
});

describe("suggestTransfers (greedy)", () => {
  it("produces few transfers that zero every balance", () => {
    const net: Record<string, number> = { me: 50, a: -30, b: -20, c: 10, d: -10 };
    const transfers = suggestTransfers(net);
    const after = { ...net };
    for (const t of transfers) {
      after[t.fromId] = (after[t.fromId] ?? 0) + t.amount;
      after[t.toId] = (after[t.toId] ?? 0) - t.amount;
    }
    for (const v of Object.values(after)) expect(Math.abs(v)).toBeLessThan(0.005);
    expect(transfers.length).toBeLessThanOrEqual(4);
    expect(transfers[0]).toEqual({ fromId: "a", toId: "me", amount: 30 });
  });
});

describe("my share vs. what I paid", () => {
  it("isPaidByMe: missing payer = me", () => {
    expect(isPaidByMe({})).toBe(true);
    expect(isPaidByMe({ paidBy: ME_ID })).toBe(true);
    expect(isPaidByMe({ paidBy: "dana" })).toBe(false);
  });

  it("myShareOf: my share regardless of who paid; 0 when I'm not a participant", () => {
    expect(myShareOf({ amount: 90, currency: "ILS", paidBy: "dana", splitWith: [ME_ID, "dana", "b"] })).toBe(30);
    expect(myShareOf({ amount: 90, currency: "ILS", paidBy: ME_ID, splitWith: ["dana", "b"] })).toBe(0);
  });

  it("myShareOf on an unbalanced custom split falls back to my entered amount, else an equal share", () => {
    const broken: SplitExpenseInput = { amount: 120, currency: "ILS", splitWith: [ME_ID, "a"], splitMode: "custom", splitAmounts: { me: 60, a: 30 } };
    expect(hasInvalidSplit(broken)).toBe(true);
    expect(myShareOf(broken)).toBe(60);
    expect(myShareOf({ ...broken, splitAmounts: { a: 30 } })).toBe(60);
    expect(hasInvalidSplit({ ...broken, splitAmounts: { me: 90, a: 30 } })).toBe(false);
  });

  it("summarizeExpenses counts only my share and skips shared expenses I'm not part of", () => {
    const convert = makeConverter({});
    const s = summarizeExpenses(
      [
        { amount: 100, currency: "ILS", category: "אוכל" },
        { amount: 90, currency: "ILS", category: "אוכל", paidBy: "dana", splitWith: [ME_ID, "dana", "b"] },
        { amount: 50, currency: "ILS", category: "מונית", paidBy: ME_ID, splitWith: ["dana"] },
      ],
      "ILS",
      convert,
    );
    expect(s.total).toBe(130);
    expect(s.expenseCount).toBe(2);
    expect(s.byCategory).toEqual([{ category: "אוכל", amount: 130 }]);
  });

  it("CSV export includes payer and my-share columns and hides my card for companion-paid rows", () => {
    const expenses: Expense[] = [
      { id: "1", title: "ארוחה", category: "מסעדות", currency: "ILS", amount: 90, date: "2026-01-01", paymentMethod: "credit", cardId: "c1", paidBy: "dana", splitWith: [ME_ID, "dana", "b"] },
    ];
    const csv = buildExpenseReportCSV(expenses, [{ id: "c1", nickname: "ויזה", issuer: "Visa", last4: "1234", currency: "ILS", color: "#000" }], [{ id: "dana", name: "דנה", createdAt: "2026-01-01" }]);
    const [header, row] = csv.split("\n");
    expect(header).toContain("החלק שלי");
    expect(header).toContain("שילם/ה");
    expect(row).toContain('"30"');
    expect(row).toContain('"דנה"');
    expect(row).not.toContain("1234");
  });
});

describe("scaleSplitAmounts", () => {
  it("scales proportionally to the new total, cent-exact", () => {
    const r = scaleSplitAmounts({ me: 60, a: 40 }, [ME_ID, "a"], 150);
    expect(r).toEqual({ me: 90, a: 60 });
  });

  it("puts the rounding remainder on the largest share and sums exactly", () => {
    const r = scaleSplitAmounts({ me: 50, a: 30, b: 20 }, [ME_ID, "a", "b"], 100.01);
    const cents = Object.values(r).reduce((s, v) => s + Math.round(v * 100), 0);
    expect(cents).toBe(10001);
    expect(r.me).toBe(50.01);
    expect(customSplitDifference(100.01, r, [ME_ID, "a", "b"])).toBe(0);
  });

  it("falls back to an equal split when every share is 0", () => {
    expect(scaleSplitAmounts({ me: 0, a: 0 }, [ME_ID, "a"], 10)).toEqual({ me: 5, a: 5 });
  });
});
