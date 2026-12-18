import { describe, expect, it } from "vitest";
import {
  MAX_OCR_BASE64_LENGTH,
  boundedString,
  checkOcrInput,
  clampRadiusMultiplier,
  countPdfPages,
  filterAllowed,
  formatCoord,
  isValidLat,
  isValidLng,
  normalizeCountryCode,
} from "../lib/input-validation";

describe("coordinates (M2)", () => {
  it("accepts numbers in range", () => {
    expect(isValidLat(32.08)).toBe(true);
    expect(isValidLat(-90)).toBe(true);
    expect(isValidLng(180)).toBe(true);
    expect(isValidLng(-34.78)).toBe(true);
  });

  it("rejects out-of-range, non-finite and non-number input (incl. Overpass injection strings)", () => {
    expect(isValidLat(90.0001)).toBe(false);
    expect(isValidLng(-180.5)).toBe(false);
    expect(isValidLat(Number.NaN)).toBe(false);
    expect(isValidLng(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidLat("32.1")).toBe(false);
    expect(isValidLat("0,0);node(-90,-180,90,180);out;(")).toBe(false);
    expect(isValidLng(null)).toBe(false);
    expect(isValidLng({})).toBe(false);
  });

  it("formats coordinates as plain decimals (no exponent) for query text", () => {
    expect(formatCoord(1e-7)).toBe("0.000000");
    expect(formatCoord(-33.123456789)).toBe("-33.123457");
    expect(formatCoord(32.08)).toMatch(/^-?\d+\.\d{6}$/);
  });
});

describe("radius multiplier (M2)", () => {
  it("clamps to 1..4 and defaults junk to 1", () => {
    expect(clampRadiusMultiplier(1)).toBe(1);
    expect(clampRadiusMultiplier(2)).toBe(2);
    expect(clampRadiusMultiplier(100000)).toBe(4);
    expect(clampRadiusMultiplier(0)).toBe(1);
    expect(clampRadiusMultiplier(-5)).toBe(1);
    expect(clampRadiusMultiplier(Number.NaN)).toBe(1);
    expect(clampRadiusMultiplier("3")).toBe(1);
  });
});

describe("filterAllowed (M2)", () => {
  const allowed = ["parking", "fuel", "atm"] as const;
  it("keeps only allow-listed, de-duplicated values up to max", () => {
    expect(filterAllowed(["fuel", "evil", "fuel", "atm"], allowed, 6)).toEqual(["fuel", "atm"]);
    expect(filterAllowed(["parking", "fuel", "atm"], allowed, 2)).toEqual(["parking", "fuel"]);
    expect(filterAllowed(['parking"](around:999999,0,0);', 42], allowed, 6)).toEqual([]);
  });
  it("returns [] for non-arrays", () => {
    expect(filterAllowed("fuel", allowed, 6)).toEqual([]);
    expect(filterAllowed(null, allowed, 6)).toEqual([]);
  });
});

describe("strings (M2)", () => {
  it("boundedString trims and enforces max length", () => {
    expect(boundedString("  Rome  ", 200)).toBe("Rome");
    expect(boundedString("", 200)).toBeNull();
    expect(boundedString("   ", 200)).toBeNull();
    expect(boundedString("x".repeat(201), 200)).toBeNull();
    expect(boundedString("x".repeat(200), 200)).toHaveLength(200);
    expect(boundedString(123, 200)).toBeNull();
  });

  it("normalizeCountryCode accepts only two Latin letters", () => {
    expect(normalizeCountryCode("IT")).toBe("IT");
    expect(normalizeCountryCode("jp")).toBe("jp");
    expect(normalizeCountryCode("ITA")).toBeNull();
    expect(normalizeCountryCode("it&polygon_geojson=1")).toBeNull();
    expect(normalizeCountryCode(null)).toBeNull();
    expect(normalizeCountryCode(undefined)).toBeNull();
  });
});

function fakePdf(pageCount: number, opts: { withCount?: boolean; withPageObjects?: boolean } = {}): string {
  const { withCount = true, withPageObjects = true } = opts;
  const parts = ["%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"];
  if (withCount) parts.push(`2 0 obj << /Type /Pages /Kids [] /Count ${pageCount} >> endobj\n`);
  if (withPageObjects) for (let i = 0; i < pageCount; i++) parts.push(`${3 + i} 0 obj << /Type /Page /Parent 2 0 R >> endobj\n`);
  parts.push("%%EOF");
  return Buffer.from(parts.join(""), "latin1").toString("base64");
}

describe("OCR input (M3)", () => {
  it("countPdfPages counts /Type /Page objects and the /Pages /Count", () => {
    expect(countPdfPages(Buffer.from(fakePdf(1), "base64"))).toBe(1);
    expect(countPdfPages(Buffer.from(fakePdf(12), "base64"))).toBe(12);
    expect(countPdfPages(Buffer.from(fakePdf(30, { withPageObjects: false }), "base64"))).toBe(30);
    expect(countPdfPages(Buffer.from(fakePdf(7, { withCount: false }), "base64"))).toBe(7);
  });

  it("countPdfPages returns null when it cannot tell (not a PDF / hidden page tree)", () => {
    expect(countPdfPages(Buffer.from("hello"))).toBeNull();
    expect(countPdfPages(Buffer.from(fakePdf(3, { withCount: false, withPageObjects: false }), "base64"))).toBeNull();
  });

  it("accepts allowed image types and short PDFs", () => {
    expect(checkOcrInput("aGVsbG8=", "image/jpeg")).toEqual({ ok: true, mimeType: "image/jpeg" });
    expect(checkOcrInput("aGVsbG8=", "image/png").ok).toBe(true);
    expect(checkOcrInput("aGVsbG8=", "image/webp").ok).toBe(true);
    expect(checkOcrInput(fakePdf(2), "application/pdf").ok).toBe(true);
  });

  it("rejects other mime types, empty and oversized input", () => {
    expect(checkOcrInput("aGVsbG8=", "image/svg+xml").ok).toBe(false);
    expect(checkOcrInput("aGVsbG8=", "text/html").ok).toBe(false);
    expect(checkOcrInput("aGVsbG8=", undefined).ok).toBe(false);
    expect(checkOcrInput("", "image/jpeg").ok).toBe(false);
    expect(checkOcrInput(42, "image/jpeg").ok).toBe(false);
    expect(checkOcrInput("A".repeat(MAX_OCR_BASE64_LENGTH + 1), "image/jpeg").ok).toBe(false);
  });

  it("rejects long PDFs and PDFs whose page count is unknown", () => {
    expect(checkOcrInput(fakePdf(3), "application/pdf").ok).toBe(false);
    expect(checkOcrInput(fakePdf(40, { withPageObjects: false }), "application/pdf").ok).toBe(false);
    expect(checkOcrInput(Buffer.from("not a pdf").toString("base64"), "application/pdf").ok).toBe(false);
  });
});
