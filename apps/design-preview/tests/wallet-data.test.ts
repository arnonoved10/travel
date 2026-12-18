import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUILTIN_CATEGORIES,
  addCustomCategory,
  allCategories,
  buildExpenseReportCSV,
  categoryColor,
  currencyMeta,
  defaultCurrencyPriority,
  loadJSON,
  nowTime,
  parseBackupJSON,
  resolveLocalCurrency,
  today,
  tripScopedKey,
  type Expense,
} from "../app/wallet-data";
import { IS_JERUSALEM } from "./tz";

afterEach(() => {
  vi.useRealTimers();
});

describe("today() / nowTime() use the device's local date", () => {
  it("just after local midnight returns the new local day (not UTC)", () => {
    vi.useFakeTimers();
    // 00:30 מקומי ב-18/12 — ב-UTC זה עדיין 17/12 בישראל
    vi.setSystemTime(new Date(2026, 11, 18, 0, 30, 0));
    expect(today()).toBe("2026-12-18");
    expect(nowTime()).toBe("00:30");
    if (IS_JERUSALEM) expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-17");
  });
  it("late evening returns the same local day (not tomorrow-in-UTC)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 17, 23, 45, 0));
    expect(today()).toBe("2026-12-17");
    expect(nowTime()).toBe("23:45");
    if (!IS_JERUSALEM) expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-18");
  });
  it("fixed UTC instant maps to the correct local day per TZ", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T23:30:00Z"));
    // ישראל 01:30 ב-18/12, ניו-יורק 18:30 ב-17/12
    expect(today()).toBe(IS_JERUSALEM ? "2026-12-18" : "2026-12-17");
  });
  it("pads single-digit month/day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 5, 12, 0, 0));
    expect(today()).toBe("2026-01-05");
  });
});

describe("currency helpers", () => {
  it("defaultCurrencyPriority puts local first and de-duplicates", () => {
    expect(defaultCurrencyPriority("JPY")).toEqual(["JPY", "USD", "EUR", "ILS"]);
    expect(defaultCurrencyPriority("EUR")).toEqual(["EUR", "USD", "ILS"]);
    expect(defaultCurrencyPriority(null)).toEqual(["USD", "EUR", "ILS"]);
    expect(defaultCurrencyPriority(undefined)).toEqual(["USD", "EUR", "ILS"]);
    expect(defaultCurrencyPriority("")).toEqual(["USD", "EUR", "ILS"]);
  });
  it("currencyMeta: catalog, full ISO list, unknown passthrough", () => {
    expect(currencyMeta("ILS")).toEqual({ code: "ILS", name: "שקל חדש", symbol: "₪" });
    expect(currencyMeta("JPY").symbol).toBe("¥");
    expect(currencyMeta("XYZ")).toEqual({ code: "XYZ", name: "XYZ", symbol: "XYZ" });
  });
  it("resolveLocalCurrency priority: manual > trip > geo > base", () => {
    const base = { manualCountryCode: null, geoCountryCode: null, baseCurrency: "ILS" };
    expect(resolveLocalCurrency({ ...base, manualCountryCode: "JP", tripCountryCode: "TH", geoCountryCode: "US" })).toMatchObject({ currencyCode: "JPY", source: "manual" });
    expect(resolveLocalCurrency({ ...base, tripCountryCode: "TH", geoCountryCode: "US" })).toMatchObject({ currencyCode: "THB", source: "trip" });
    expect(resolveLocalCurrency({ ...base, geoCountryCode: "US" })).toMatchObject({ currencyCode: "USD", source: "geo" });
    expect(resolveLocalCurrency(base)).toMatchObject({ currencyCode: "ILS", source: "default", countryCode: "IL" });
  });
  it("resolveLocalCurrency skips unknown country codes", () => {
    expect(resolveLocalCurrency({ manualCountryCode: "ZZ", geoCountryCode: "ZZ", baseCurrency: "EUR", tripCountryCode: "ZZ" }).source).toBe("default");
  });
});

describe("storage helpers", () => {
  it("tripScopedKey", () => {
    expect(tripScopedKey("k-v1", "abc")).toBe("k-v1::trip-abc");
  });
  it("loadJSON falls back on missing / corrupt / null", () => {
    expect(loadJSON("missing", 7)).toBe(7);
    localStorage.setItem("bad", "{oops");
    expect(loadJSON("bad", [])).toEqual([]);
    localStorage.setItem("nul", "null");
    expect(loadJSON("nul", "fb")).toBe("fb");
    localStorage.setItem("zero", "0");
    expect(loadJSON("zero", 5)).toBe(0);
  });
  it("custom categories: trimmed, de-duplicated, builtins rejected", () => {
    expect(addCustomCategory("  מסאז' ")).toEqual([]); // "מסאז'" כבר מובנית
    expect(addCustomCategory("  שייט ")).toEqual(["שייט"]);
    expect(addCustomCategory("שייט")).toEqual(["שייט"]);
    expect(addCustomCategory("   ")).toEqual(["שייט"]);
    expect(allCategories()).toEqual([...BUILTIN_CATEGORIES, "שייט"]);
  });
});

describe("categoryColor", () => {
  it("builtin color wins, custom is deterministic", () => {
    expect(categoryColor("מלון", { מלון: "#123456" })).toBe("#123456");
    const c1 = categoryColor("שייט", {});
    expect(c1).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(categoryColor("שייט", {})).toBe(c1);
  });
});

describe("backup / CSV", () => {
  it("parseBackupJSON validates and defaults", () => {
    expect(parseBackupJSON("not json")).toMatchObject({ ok: false, reason: "invalid-json" });
    expect(parseBackupJSON("{}")).toMatchObject({ ok: false, reason: "invalid-structure" });
    const r = parseBackupJSON(JSON.stringify({ balances: [], expenses: [] }));
    expect(r.ok && r.state).toMatchObject({ cards: [], additions: [], conversions: [], receipts: {}, baseCurrency: "ILS", budget: null });
  });
  it("CSV escapes quotes and commas", () => {
    const e: Expense = { id: "e1", title: 'ארוחה "טובה", ערב', category: "מסעדות", currency: "EUR", amount: 12.5, date: "2026-12-17", paymentMethod: "cash" };
    const csv = buildExpenseReportCSV([e], []);
    const [, row] = csv.split("\n");
    expect(row).toBe('"2026-12-17","","ארוחה ""טובה"", ערב","מסעדות","EUR","12.5","","מזומן","","","12.5","אני"');
  });
});
