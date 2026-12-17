import { describe, expect, it } from "vitest";
import { addDaysISO, diffDaysISO, datesInRange, shiftTripContent, countOutOfRange, makeConverter, summarizeExpenses, computeLifetimeStats, type StatsTripInput } from "../app/trip-stats";
import type { TripStop, TripActivity } from "../app/trip-content";

describe("date helpers", () => {
  it("adds days across month/year and DST boundaries", () => {
    expect(addDaysISO("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDaysISO("2026-03-26", 2)).toBe("2026-03-28"); // מעבר שעון קיץ בישראל
    expect(addDaysISO("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysISO("2026-01-05", -5)).toBe("2025-12-31");
  });
  it("diffs and ranges", () => {
    expect(diffDaysISO("2026-10-24", "2026-11-03")).toBe(10);
    expect(datesInRange("2026-01-30", "2026-02-01")).toEqual(["2026-01-30", "2026-01-31", "2026-02-01"]);
    expect(datesInRange("2026-02-01", "2026-01-30")).toEqual([]);
  });
});

describe("shiftTripContent", () => {
  const stops: TripStop[] = [
    { id: "s1", city: "עיר א", countryCode: "IT", startDate: "2026-05-01", endDate: "2026-05-03", transportToNext: "רכבת", status: "בוצע" },
    { id: "s2", city: "עיר ב", countryCode: "IT", startDate: "2026-05-04", endDate: "2026-05-05", transportToNext: "" },
  ];
  const activities: Record<string, TripActivity[]> = {
    "2026-05-02": [{ id: "a1", time: "10:00", durationLabel: "", title: "מוזיאון", category: "אתר", location: "", notes: "", order: 0 }],
    "2026-05-03": [],
  };
  let n = 0;
  const makeId = (p: string) => `${p}-new-${++n}`;

  it("shifts dates, assigns new ids, drops stop status, skips empty days", () => {
    const out = shiftTripContent(stops, activities, 31, makeId);
    expect(out.stops.map((s) => [s.startDate, s.endDate])).toEqual([
      ["2026-06-01", "2026-06-03"],
      ["2026-06-04", "2026-06-05"],
    ]);
    expect(out.stops.map((s) => s.id)).not.toContain("s1");
    expect(out.stops.every((s) => s.id.includes("-new-"))).toBe(true);
    expect(out.stops[0]!.status).toBeUndefined();
    expect(out.stops[0]!.transportToNext).toBe("רכבת");
    expect(Object.keys(out.activities)).toEqual(["2026-06-02"]);
    expect(out.activities["2026-06-02"]![0]!.id).not.toBe("a1");
    expect(out.activities["2026-06-02"]![0]!.order).toBe(0);
    // המקור לא שונה
    expect(stops[0]!.startDate).toBe("2026-05-01");
  });

  it("reports items outside the new range", () => {
    const out = shiftTripContent(stops, activities, 0, makeId);
    expect(countOutOfRange(out, "2026-05-01", "2026-05-03")).toEqual({ stops: 1, activityDays: 0 });
  });
});

describe("currency + expenses", () => {
  const convert = makeConverter({ ILS: 1, USD: 4, EUR: 5 });
  it("converts via ILS and returns null for unknown currency", () => {
    expect(convert(10, "USD", "ILS")).toBe(40);
    expect(convert(10, "EUR", "USD")).toBe(12.5);
    expect(convert(10, "XYZ", "ILS")).toBeNull();
    expect(convert(10, "XYZ", "XYZ")).toBe(10);
    expect(makeConverter(null)(5, "USD", "ILS")).toBeNull();
  });
  it("summarizes by category and keeps unconverted amounts separate", () => {
    const s = summarizeExpenses(
      [
        { amount: 10, currency: "USD", category: "מסעדות" },
        { amount: 100, currency: "ILS", category: "מלון" },
        { amount: 5, currency: "USD", category: "מסעדות" },
        { amount: 7, currency: "XYZ", category: "אחר" },
      ],
      "ILS",
      convert,
    );
    expect(s.total).toBe(160);
    expect(s.byCategory).toEqual([
      { category: "מלון", amount: 100 },
      { category: "מסעדות", amount: 60 },
    ]);
    expect(s.unconverted).toEqual({ XYZ: 7 });
    expect(s.expenseCount).toBe(4);
  });
});

describe("computeLifetimeStats", () => {
  const convert = makeConverter({ ILS: 1, USD: 4 });
  const trips: StatsTripInput[] = [
    { id: "past", name: "עבר", countryCode: "IT", startDate: "2026-05-01", endDate: "2026-05-05", stopCountryCodes: ["FR"], expenses: [{ amount: 10, currency: "USD", category: "מסעדות" }] },
    { id: "now", name: "הווה", countryCode: "JP", startDate: "2026-12-15", endDate: "2026-12-20", stopCountryCodes: [], expenses: [{ amount: 50, currency: "ILS", category: "מלון" }] },
    { id: "future", name: "עתיד", countryCode: "IT", startDate: "2027-03-01", endDate: "2027-03-03", stopCountryCodes: ["TH"], expenses: [] },
  ];
  it("counts trips, countries, days and spend", () => {
    const s = computeLifetimeStats(trips, "ILS", convert, "2026-12-17");
    expect(s.tripsCount).toBe(3);
    expect(s.startedTripsCount).toBe(2);
    expect(s.visitedCountryCodes).toEqual(["FR", "IT", "JP"]);
    expect(s.plannedCountryCodes).toEqual(["TH"]); // IT כבר ביקרת
    expect(s.daysTravelled).toBe(5 + 3);
    expect(s.daysPlanned).toBe(3 + 3);
    expect(s.totalSpent).toBe(90);
    expect(s.spendByTrip.map((t) => t.tripId)).toEqual(["now", "past", "future"]);
    expect(s.topCategories[0]).toEqual({ category: "מלון", amount: 50 });
  });
  it("handles no trips", () => {
    const s = computeLifetimeStats([], "ILS", convert, "2026-12-17");
    expect(s).toMatchObject({ tripsCount: 0, daysTravelled: 0, totalSpent: 0, topCategories: [] });
  });
});
