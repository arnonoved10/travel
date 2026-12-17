import { describe, expect, it } from "vitest";
import { EMERGENCY_NUMBERS, FALLBACK_INTERNATIONAL_NUMBER, emergencyNumbersFor } from "../app/emergency-numbers";

describe("emergencyNumbersFor", () => {
  it("finds known countries", () => {
    expect(emergencyNumbersFor("IL")).toEqual({ police: "100", ambulance: "101", fire: "102" });
    expect(emergencyNumbersFor("US")?.general).toBe("911");
    expect(emergencyNumbersFor("GB")?.general).toBe("999");
    expect(emergencyNumbersFor("TH")?.tourist).toBe("1155");
  });
  it("is case-insensitive", () => {
    expect(emergencyNumbersFor("jp")).toBe(EMERGENCY_NUMBERS.JP);
    expect(emergencyNumbersFor("Fr")).toBe(EMERGENCY_NUMBERS.FR);
  });
  it("returns null for unknown / empty input (caller then uses the fallback)", () => {
    expect(emergencyNumbersFor("ZZ")).toBeNull();
    expect(emergencyNumbersFor("")).toBeNull();
    expect(emergencyNumbersFor(null)).toBeNull();
    expect(emergencyNumbersFor(undefined)).toBeNull();
    expect(FALLBACK_INTERNATIONAL_NUMBER).toBe("112");
  });
  it("does not leak Object.prototype members as countries", () => {
    expect(emergencyNumbersFor("constructor")).toBeNull();
    expect(emergencyNumbersFor("toString")).toBeNull();
    expect(emergencyNumbersFor("__proto__")).toBeNull();
  });
  it("South Korea note: 112 is police, not a general number", () => {
    const kr = emergencyNumbersFor("kr")!;
    expect(kr.general).toBeUndefined();
    expect(kr.police).toBe("112");
    expect(kr.note).toBeTruthy();
  });
});

describe("EMERGENCY_NUMBERS table integrity", () => {
  const entries = Object.entries(EMERGENCY_NUMBERS);
  it("keys are ISO alpha-2 uppercase", () => {
    for (const [code] of entries) expect(code).toMatch(/^[A-Z]{2}$/);
  });
  it("every country has at least one usable number, all numeric", () => {
    for (const [code, n] of entries) {
      const nums = [n.general, n.police, n.ambulance, n.fire, n.tourist].filter(Boolean) as string[];
      expect(nums.length, code).toBeGreaterThan(0);
      for (const num of nums) expect(num, code).toMatch(/^\d{2,5}$/);
    }
  });
  it("countries without a general number have police AND ambulance", () => {
    for (const [code, n] of entries) {
      if (n.general) continue;
      expect(n.police, code).toBeTruthy();
      expect(n.ambulance, code).toBeTruthy();
    }
  });
});
