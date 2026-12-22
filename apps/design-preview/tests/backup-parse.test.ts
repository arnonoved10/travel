import { describe, expect, it } from "vitest";
import { isValidISODate, parseBackupJSON, type WalletState } from "../app/wallet-data";

// נתונים בדיוניים בלבד.
const validExpense = { id: "tx-1", title: "ארוחת ערב", category: "מסעדות", currency: "EUR", amount: 42.5, date: "2026-12-17", time: "20:00", paymentMethod: "cash" };
const validBalance = { code: "EUR", balance: 100, spent: 42.5, lastUpdated: "2026-12-17" };

function backup(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ version: 3, balances: [validBalance], expenses: [validExpense], ...overrides });
}

describe("parseBackupJSON — trip identity (BUG-3)", () => {
  it("returns the trip id and name stored in the backup", () => {
    const r = parseBackupJSON(backup({ tripId: "trip-italy-test", tripName: "איטליה", exportedAt: "2026-12-17T10:00:00.000Z" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tripId).toBe("trip-italy-test");
    expect(r.tripName).toBe("איטליה");
    expect(r.exportedAt).toBe("2026-12-17T10:00:00.000Z");
    expect(r.state.expenses).toHaveLength(1);
  });

  it("legacy backup without trip id → tripId null (caller must warn)", () => {
    const r = parseBackupJSON(JSON.stringify({ version: 2, balances: [validBalance], expenses: [validExpense] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tripId).toBeNull();
    expect(r.tripName).toBeNull();
  });

  it("ignores a non-string trip id", () => {
    const r = parseBackupJSON(backup({ tripId: 123, tripName: ["x"] }));
    expect(r.ok && r.tripId).toBeNull();
  });

  it("does not leak trip metadata into the wallet state", () => {
    const r = parseBackupJSON(backup({ tripId: "trip-1", tripName: "יפן" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const keys = Object.keys(r.state) as (keyof WalletState)[];
    expect(keys).not.toContain("tripId");
    expect(keys).not.toContain("tripName");
  });
});

describe("parseBackupJSON — per-record validation (BUG-11)", () => {
  it("accepts a fully valid backup with every record type", () => {
    const r = parseBackupJSON(
      backup({
        cards: [{ id: "card-1", nickname: "ויזה בדיקה", issuer: "בנק דמו", last4: "4242", currency: "ILS", color: "#7C3AED", creditLimit: 5000 }],
        additions: [{ id: "add-1", currency: "EUR", amount: 200, source: "atm_withdrawal", date: "2026-12-16" }],
        conversions: [{ id: "cnv-1", fromCurrency: "ILS", fromAmount: 400, toCurrency: "EUR", toAmount: 100, dateTime: "2026-12-16T09:00", effectiveRate: 0.25 }],
        companions: [{ id: "cmp-1", name: "דנה בדיקה", createdAt: "2026-12-15" }],
        settlements: [{ id: "st-1", fromId: "cmp-1", toId: "me", amount: 20, currency: "EUR", date: "2026-12-17" }],
        deposits: [{ id: "dep-1", title: "פיקדון רכב", amount: 200, currency: "EUR", paymentMethod: "credit", dateGiven: "2026-12-17", status: "pending" }],
        receipts: { "rcpt-1": "data:image/jpeg;base64,AAAA" },
        budget: { amount: 3000, currency: "EUR" },
        baseCurrency: "EUR",
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.cards).toHaveLength(1);
    expect(r.state.deposits).toHaveLength(1);
    expect(r.state.budget).toEqual({ amount: 3000, currency: "EUR" });
    expect(r.state.baseCurrency).toBe("EUR");
  });

  it.each([
    ["amount is a string", { ...validExpense, amount: "abc" }],
    ["amount is null (NaN/Infinity serialize to null)", { ...validExpense, amount: null }],
    ["missing id", { ...validExpense, id: undefined }],
    ["missing title", { ...validExpense, title: undefined }],
    ["missing currency", { ...validExpense, currency: "" }],
    ["invalid date", { ...validExpense, date: "not-a-date" }],
    ["impossible date", { ...validExpense, date: "2026-02-31" }],
    ["unknown payment method", { ...validExpense, paymentMethod: "bitcoin" }],
    ["non-numeric tip", { ...validExpense, tipAmount: "5" }],
    ["not an object", "just a string"],
  ])("rejects an expense whose %s", (_label, badExpense) => {
    const r = parseBackupJSON(backup({ expenses: [validExpense, badExpense] }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("invalid-records");
    expect(r.invalidCount).toBe(1);
    expect(r.invalidSections).toEqual(["expenses"]);
    expect(r.message).toContain("הוצאות");
  });

  it("rejects a balance without a numeric balance or code", () => {
    const r = parseBackupJSON(backup({ balances: [{ code: "EUR", balance: "100" }, { balance: 5 }] }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.invalidCount).toBe(2);
    expect(r.invalidSections).toEqual(["balances"]);
  });

  it("fills spent/lastUpdated for older balances that lack them", () => {
    const r = parseBackupJSON(backup({ balances: [{ code: "USD", balance: 50 }] }));
    expect(r.ok && r.state.balances[0]).toEqual({ code: "USD", balance: 50, spent: 0, lastUpdated: "" });
  });

  it("counts broken records across all sections and names them", () => {
    const r = parseBackupJSON(
      backup({
        cards: [{ id: "card-1", nickname: "x", last4: "1", currency: "ILS", creditLimit: "lots" }],
        additions: [{ id: "a", currency: "EUR", amount: 10, source: "other", date: "yesterday" }],
        conversions: [{ id: "c", fromCurrency: "ILS", fromAmount: 1, toCurrency: "EUR", toAmount: "x", dateTime: "2026-12-16" }],
        companions: [{ id: "cmp" }],
        settlements: [{ id: "s", fromId: "a", toId: "b", amount: 1, currency: "EUR" }],
        deposits: [{ id: "d", title: "t", amount: 1, currency: "EUR", paymentMethod: "cash", dateGiven: "2026-12-17", status: "lost" }],
        receipts: { r1: 42 },
        budget: { amount: "x", currency: "ILS" },
      }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.invalidCount).toBe(8);
    expect(r.invalidSections).toEqual(["cards", "additions", "conversions", "companions", "settlements", "deposits", "receipts", "budget"]);
  });

  it("rejects a non-object receipts map", () => {
    const r = parseBackupJSON(backup({ receipts: "oops" }));
    expect(r.ok).toBe(false);
  });

  it("treats a null budget as no budget (not broken)", () => {
    const r = parseBackupJSON(backup({ budget: null }));
    expect(r.ok && r.state.budget).toBeNull();
  });
});

describe("isValidISODate", () => {
  it("accepts real dates only", () => {
    expect(isValidISODate("2026-12-18")).toBe(true);
    expect(isValidISODate("2024-02-29")).toBe(true);
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("not-a-date")).toBe(false);
    expect(isValidISODate("2026-1-5")).toBe(false);
    expect(isValidISODate(null)).toBe(false);
    expect(isValidISODate("")).toBe(false);
  });
});

describe("parseBackupJSON — קבלות רק מתוך הקובץ (אבטחה)", () => {
  it("קבלה שמפנה לכתובת רשת = רשומה פגומה, והקובץ לא נטען", () => {
    const r = parseBackupJSON(backup({ receipts: { a: "data:image/png;base64,AAAA", b: "https://evil.example/x.png" } }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("invalid-records");
  });
});
