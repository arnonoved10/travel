import { describe, expect, it } from "vitest";
import {
  countActivities,
  countDatesWithoutActivity,
  firstDateWithoutActivity,
  optimizeActivityOrder,
  saveActivities,
  sortActivities,
  type TripActivity,
} from "../app/trip-content";

// localStorage בזיכרון מוזרק לפני כל בדיקה ב-tests/setup-tz.ts.

const TRIP = "test-trip";

function act(id: string, extra: Partial<TripActivity> = {}): TripActivity {
  return { id, time: "", durationLabel: "", title: `פעילות ${id}`, category: "עוד", location: "", notes: "", ...extra };
}

describe("sortActivities", () => {
  it("sorts by time when no order is set", () => {
    const list = [act("a", { time: "14:00" }), act("b", { time: "08:30" }), act("c", { time: "11:15" })];
    expect(sortActivities(list).map((a) => a.id)).toEqual(["b", "c", "a"]);
  });
  it("explicit order wins and comes before un-ordered items", () => {
    const list = [act("a", { time: "08:00" }), act("b", { time: "20:00", order: 1 }), act("c", { time: "09:00", order: 0 })];
    expect(sortActivities(list).map((a) => a.id)).toEqual(["c", "b", "a"]);
  });
  it("order 0 is treated as set (not falsy)", () => {
    const list = [act("a", { time: "01:00" }), act("b", { time: "23:00", order: 0 })];
    expect(sortActivities(list).map((a) => a.id)).toEqual(["b", "a"]);
  });
  it("does not mutate the input", () => {
    const list = [act("a", { time: "14:00" }), act("b", { time: "08:30" })];
    sortActivities(list);
    expect(list.map((a) => a.id)).toEqual(["a", "b"]);
  });
});

describe("optimizeActivityOrder", () => {
  // נקודות על קו-רוחב 0, לפי קו-אורך — מרחקים צפויים מראש.
  const at = (id: string, lon: number) => act(id, { lat: 0, lon });

  it("<=2 geocoded: keeps order, non-geocoded appended", () => {
    expect(optimizeActivityOrder([at("a", 0), act("x"), at("b", 1)])).toEqual(["a", "b", "x"]);
    expect(optimizeActivityOrder([])).toEqual([]);
  });
  it("nearest-neighbour from the first item, last item stays last by default", () => {
    const list = [at("start", 0), at("far", 3), at("near", 1), at("mid", 2), at("end", 10)];
    expect(optimizeActivityOrder(list)).toEqual(["start", "near", "mid", "far", "end"]);
  });
  it("respects an explicit endId", () => {
    const list = [at("start", 0), at("a", 1), at("b", 2), at("c", 3)];
    expect(optimizeActivityOrder(list, "a")).toEqual(["start", "b", "c", "a"]);
  });
  it("endId equal to the start: start kept first, nothing pinned at end", () => {
    const list = [at("start", 0), at("c", 3), at("a", 1), at("b", 2)];
    expect(optimizeActivityOrder(list, "start")).toEqual(["start", "a", "b", "c"]);
  });
  it("unknown endId is ignored", () => {
    const list = [at("start", 0), at("c", 3), at("a", 1), at("b", 2)];
    expect(optimizeActivityOrder(list, "nope")).toEqual(["start", "a", "b", "c"]);
  });
  it("lat/lon of 0 counts as geocoded; missing coords go last in original order", () => {
    const list = [at("s", 0), act("x1"), at("p", 5), act("x2", { lat: 1 }), at("q", 1), at("e", 9)];
    const out = optimizeActivityOrder(list);
    expect(out).toEqual(["s", "q", "p", "e", "x1", "x2"]);
    expect(new Set(out).size).toBe(list.length);
  });
});

describe("date-range helpers (firstDateWithoutActivity / countDatesWithoutActivity)", () => {
  function seed(dates: string[]) {
    const map: Record<string, TripActivity[]> = {};
    for (const d of dates) map[d] = [act(`a-${d}`)];
    saveActivities(TRIP, map);
  }

  it("empty storage: every day is empty", () => {
    expect(firstDateWithoutActivity(TRIP, "2026-12-20", "2026-12-24")).toBe("2026-12-20");
    expect(countDatesWithoutActivity(TRIP, "2026-12-20", "2026-12-24")).toBe(5);
  });
  it("finds the first gap and counts gaps", () => {
    seed(["2026-12-20", "2026-12-21", "2026-12-23"]);
    expect(firstDateWithoutActivity(TRIP, "2026-12-20", "2026-12-24")).toBe("2026-12-22");
    expect(countDatesWithoutActivity(TRIP, "2026-12-20", "2026-12-24")).toBe(2);
    expect(countActivities(TRIP)).toBe(3);
  });
  it("fully planned trip -> null / 0", () => {
    seed(["2026-12-20", "2026-12-21"]);
    expect(firstDateWithoutActivity(TRIP, "2026-12-20", "2026-12-21")).toBeNull();
    expect(countDatesWithoutActivity(TRIP, "2026-12-20", "2026-12-21")).toBe(0);
  });
  it("a date key with an empty list counts as empty", () => {
    saveActivities(TRIP, { "2026-12-20": [] });
    expect(firstDateWithoutActivity(TRIP, "2026-12-20", "2026-12-20")).toBe("2026-12-20");
  });
  it("single-day and inverted ranges", () => {
    expect(countDatesWithoutActivity(TRIP, "2026-12-20", "2026-12-20")).toBe(1);
    expect(countDatesWithoutActivity(TRIP, "2026-12-21", "2026-12-20")).toBe(0);
    expect(firstDateWithoutActivity(TRIP, "2026-12-21", "2026-12-20")).toBeNull();
  });
  it("is scoped per trip", () => {
    seed(["2026-12-20"]);
    expect(countDatesWithoutActivity("other-trip", "2026-12-20", "2026-12-20")).toBe(1);
  });
  it("ignores corrupt storage", () => {
    localStorage.setItem("design-preview-trip-activities-v1::trip-" + TRIP, "{not json");
    expect(countDatesWithoutActivity(TRIP, "2026-12-20", "2026-12-21")).toBe(2);
  });

  it("DST: US spring-forward 2026-03-08 — terminates with exact count", () => {
    seed(["2026-03-07", "2026-03-09"]);
    expect(countDatesWithoutActivity(TRIP, "2026-03-05", "2026-03-11")).toBe(5);
    expect(firstDateWithoutActivity(TRIP, "2026-03-07", "2026-03-11")).toBe("2026-03-08");
  });
  it("DST: Israel spring-forward 2026-03-27 — terminates with exact count", () => {
    seed(["2026-03-26", "2026-03-27"]);
    expect(countDatesWithoutActivity(TRIP, "2026-03-25", "2026-03-30")).toBe(4);
    expect(firstDateWithoutActivity(TRIP, "2026-03-26", "2026-03-30")).toBe("2026-03-28");
  });
  it("DST: fall-back (US 2026-11-01, Israel 2026-10-25) and month/year rollover", () => {
    expect(countDatesWithoutActivity(TRIP, "2026-10-20", "2026-11-05")).toBe(17);
    expect(countDatesWithoutActivity(TRIP, "2026-12-30", "2027-01-02")).toBe(4);
    expect(countDatesWithoutActivity(TRIP, "2028-02-27", "2028-03-01")).toBe(4); // שנה מעוברת
  });
  it("full calendar year = 365 days in this TZ", () => {
    expect(countDatesWithoutActivity(TRIP, "2026-01-01", "2026-12-31")).toBe(365);
  });
});
