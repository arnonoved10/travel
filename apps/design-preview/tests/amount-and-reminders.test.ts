import { describe, expect, it, vi } from "vitest";
import { parseAmountInput, amountInputError, amountToInput, MAX_AMOUNT } from "../app/wallet-data";

// reminders.ts מייבא מודולים שקוראים ל-localStorage רק בזמן קריאה — הפונקציה הנבדקת טהורה.
vi.mock("../app/bookings-data", () => ({ loadBookings: () => [], FLIGHT_STATUS_LABEL: {} }));
const { pruneDismissedReminderIds } = await import("../app/reminders");

describe("parseAmountInput", () => {
  it.each([
    ["12", 12],
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["12,75", 12.75],
    ["12,345,678", 12345678],
    ["1,234.5", 1234.5],
    ["1,234.56", 1234.56],
    ["1.234,56", 1234.56],
    ["1.234.567,89", 1234567.89],
    ["12.345.678", 12345678],
    ["1 000", 1000],
    ["1'000", 1000],
    [" 7 ", 7],
    [".5", 0.5],
    ["0,500", 0.5],
    ["1234,567", 1234.567],
    ["1,2345", 1.2345],
    ["-3", -3],
  ])("%s → %s", (text, expected) => {
    expect(parseAmountInput(text)).toBe(expected);
  });
  it.each(["", "   ", "abc", "1,2,3", "1..2", "1.2.3", "12a", "1e3", "1,23.4", "1.234,5,6", "1,234.5.6"])("invalid %j → NaN (not 0)", (text) => {
    expect(parseAmountInput(text)).toBeNaN();
  });
  // מפריד יחיד ואחריו בדיוק 3 ספרות — מוסכמה ישראלית: פסיק = אלפים, נקודה = עשרוני.
  it.each([
    ["1,500", 1500],
    ["12,000", 12000],
    ["1.500", 1.5],
    ["999.999", 999.999],
    ["450,50", 450.5],
  ])("single separator %j → %d", (text, expected) => {
    expect(parseAmountInput(text)).toBe(expected);
  });
  it("numbers pass through; null → NaN", () => {
    expect(parseAmountInput(4.2)).toBe(4.2);
    expect(parseAmountInput(null)).toBeNaN();
  });
});

describe("amountInputError", () => {
  it("valid amounts → null", () => {
    expect(amountInputError("1.234,56")).toBeNull();
    expect(amountInputError("1,5")).toBeNull();
    expect(amountInputError(String(MAX_AMOUNT))).toBeNull();
  });
  it("comma thousands separator is accepted (1,500 = 1500)", () => {
    expect(amountInputError("1,500")).toBeNull();
  });
  it("1e3 gets its own message, not 'greater than 0'", () => {
    const msg = amountInputError("1e3");
    expect(msg).toContain("e");
    expect(msg).not.toBe("יש להזין סכום גדול מ-0");
  });
  it("negative, zero, empty, too large", () => {
    expect(amountInputError("-300")).toBe("הסכום לא יכול להיות שלילי");
    expect(amountInputError("0")).toBe("יש להזין סכום גדול מ-0");
    expect(amountInputError("")).toBe("יש להזין סכום גדול מ-0");
    expect(amountInputError("0", { allowZero: true })).toBeNull();
    expect(amountInputError("99999999999999999999")).toContain("גדול מדי");
    expect(amountInputError("abc")).toContain("אינו מספר תקין");
  });
});

describe("amountToInput", () => {
  it.each([
    [1.234, "1.2340"],
    [1.5, "1.5"],
    [1500, "1500"],
    [999.999, "999.9990"],
  ])("%s → %j and parses back to the same number", (n, text) => {
    expect(amountToInput(n)).toBe(text);
    expect(parseAmountInput(amountToInput(n))).toBe(n);
  });
});

describe("pruneDismissedReminderIds (by age, not by current trip)", () => {
  const today = "2026-12-17";
  it("keeps recent dismissals of any trip, drops ones older than 30 days", () => {
    const ids = [
      "bk-tripA-flight-2026-12-20", // עתידי
      "dep-x-2026-11-20", // 27 ימים
      "trip-start-other-2026-11-17", // בדיוק 30 ימים — נשמר
      "empty-days-old-2026-11-16", // 31 ימים — נמחק
      "custom-id-without-date",
    ];
    expect(pruneDismissedReminderIds(ids, today)).toEqual([
      "bk-tripA-flight-2026-12-20",
      "dep-x-2026-11-20",
      "trip-start-other-2026-11-17",
      "custom-id-without-date",
    ]);
  });
});
