import { describe, expect, it } from "vitest";
import { estimatedMinutesForKm, formatKm, formatMinutes, haversineKm, totalRouteKm } from "../app/map/geo-utils";

// קואורדינטות ציבוריות של ערים (לא נתוני-משתמש).
const TEL_AVIV = { lat: 32.0853, lon: 34.7818 };
const JERUSALEM = { lat: 31.7683, lon: 35.2137 };
const TOKYO = { lat: 35.6762, lon: 139.6503 };
const KYOTO = { lat: 35.0116, lon: 135.7681 };

describe("haversineKm", () => {
  it("0 for the same point", () => {
    expect(haversineKm(TEL_AVIV, TEL_AVIV)).toBe(0);
  });
  it("Tel Aviv - Jerusalem ~ 54 km", () => {
    expect(haversineKm(TEL_AVIV, JERUSALEM)).toBeGreaterThan(52);
    expect(haversineKm(TEL_AVIV, JERUSALEM)).toBeLessThan(56);
  });
  it("Tokyo - Kyoto ~ 364 km", () => {
    expect(haversineKm(TOKYO, KYOTO)).toBeGreaterThan(355);
    expect(haversineKm(TOKYO, KYOTO)).toBeLessThan(372);
  });
  it("is symmetric", () => {
    expect(haversineKm(TOKYO, KYOTO)).toBeCloseTo(haversineKm(KYOTO, TOKYO), 9);
  });
  it("handles the antimeridian and antipodes", () => {
    expect(haversineKm({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(111.19, 1);
    expect(haversineKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(Math.PI * 6371, 3);
  });
});

describe("totalRouteKm", () => {
  it("0 for empty / single point", () => {
    expect(totalRouteKm([])).toBe(0);
    expect(totalRouteKm([TOKYO])).toBe(0);
  });
  it("sums segment by segment", () => {
    const expected = haversineKm(TEL_AVIV, JERUSALEM) + haversineKm(JERUSALEM, TEL_AVIV);
    expect(totalRouteKm([TEL_AVIV, JERUSALEM, TEL_AVIV])).toBeCloseTo(expected, 9);
  });
});

describe("estimatedMinutesForKm / formatMinutes", () => {
  it("55 km/h assumption", () => {
    expect(estimatedMinutesForKm(55)).toBe(60);
    expect(estimatedMinutesForKm(0)).toBe(0);
    expect(estimatedMinutesForKm(27.5)).toBe(30);
  });
  it("formats minutes", () => {
    expect(formatMinutes(0)).toBe("פחות מדקה");
    expect(formatMinutes(45)).toBe("45 דקות");
    expect(formatMinutes(60)).toBe("שעה");
    expect(formatMinutes(120)).toBe("שעתיים");
    expect(formatMinutes(61)).toBe("שעה ו-דקה");
    expect(formatMinutes(135)).toBe("שעתיים ו-15 דקות");
  });
});

describe("formatKm", () => {
  it("meters below 1 km", () => {
    expect(formatKm(0)).toBe("0 מ'");
    expect(formatKm(0.25)).toBe("250 מ'");
  });
  it("one decimal under 10 km, integer above", () => {
    expect(formatKm(3.456)).toBe('3.5 ק"מ');
    expect(formatKm(54.4)).toBe('54 ק"מ');
    expect(formatKm(1234.4)).toBe('1,234 ק"מ');
  });
  it("km just under 1 rounds up to 1 km, not '1000 מ''", () => {
    expect(formatKm(0.9996)).toBe('1 ק"מ');
    expect(formatKm(0.9994)).toBe("999 מ'");
  });
});
