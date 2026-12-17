import { describe, expect, it, vi } from "vitest";
import { parseAmountInput } from "../app/wallet-data";

// reminders.ts מייבא מודולים שקוראים ל-localStorage רק בזמן קריאה — הפונקציה הנבדקת טהורה.
vi.mock("../app/bookings-data", () => ({ loadBookings: () => [], FLIGHT_STATUS_LABEL: {} }));
const { pruneDismissedReminderIds } = await import("../app/reminders");

describe("parseAmountInput", () => {
  it.each([
    ["12", 12],
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["12,75", 12.75],
    ["1,500", 1500],
    ["12,345,678", 12345678],
    ["1,234.5", 1234.5],
    ["1 000", 1000],
    ["1'000", 1000],
    [" 7 ", 7],
    [".5", 0.5],
    ["-3", -3],
  ])("%s → %s", (text, expected) => {
    expect(parseAmountInput(text)).toBe(expected);
  });
  it.each(["", "   ", "abc", "1,2,3", "1..2", "1.2.3", "12a"])("invalid %j → NaN (not 0)", (text) => {
    expect(parseAmountInput(text)).toBeNaN();
  });
  it("numbers pass through; null → NaN", () => {
    expect(parseAmountInput(4.2)).toBe(4.2);
    expect(parseAmountInput(null)).toBeNaN();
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
