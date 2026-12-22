import { describe, expect, it } from "vitest";
import { formatTemperature } from "../app/temperature";

describe("formatTemperature", () => {
  it("מציג צלזיוס כפי שהוא, מעוגל", () => {
    expect(formatTemperature(7.4, "C")).toBe("7°");
    expect(formatTemperature(-0.6, "C")).toBe("-1°");
  });
  it("ממיר לפרנהייט", () => {
    expect(formatTemperature(0, "F")).toBe("32°");
    expect(formatTemperature(7, "F")).toBe("45°");
    expect(formatTemperature(100, "F")).toBe("212°");
  });
  it("ערך חסר מוצג כקו", () => {
    expect(formatTemperature(null, "C")).toBe("—");
    expect(formatTemperature(undefined, "F")).toBe("—");
    expect(formatTemperature(Number.NaN, "F")).toBe("—");
  });
});
