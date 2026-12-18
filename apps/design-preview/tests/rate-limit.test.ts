import { beforeEach, describe, expect, it } from "vitest";
import { RATE_LIMITS, isRateLimited, isUserRateLimited, rateLimitKeyCountForTests, resetRateLimitsForTests } from "../lib/rate-limit";

describe("isRateLimited (M1)", () => {
  beforeEach(() => resetRateLimitsForTests());

  it("allows up to maxCalls inside the window, then blocks", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(isRateLimited("k", 3, 1000, t0 + i)).toBe(false);
    expect(isRateLimited("k", 3, 1000, t0 + 10)).toBe(true);
  });

  it("frees up again once the window slides past old calls", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) isRateLimited("k", 3, 1000, t0);
    expect(isRateLimited("k", 3, 1000, t0 + 999)).toBe(true);
    expect(isRateLimited("k", 3, 1000, t0 + 1000)).toBe(false);
  });

  it("a blocked call does not extend the block", () => {
    const t0 = 1_000_000;
    isRateLimited("k", 1, 1000, t0);
    for (let i = 1; i < 10; i++) expect(isRateLimited("k", 1, 1000, t0 + i * 50)).toBe(true);
    expect(isRateLimited("k", 1, 1000, t0 + 1000)).toBe(false);
  });

  it("keeps users and services separate", () => {
    const now = 5_000_000;
    const { maxCalls } = RATE_LIMITS.overpass;
    for (let i = 0; i < maxCalls; i++) expect(isUserRateLimited("overpass", "user-a", now)).toBe(false);
    expect(isUserRateLimited("overpass", "user-a", now)).toBe(true);
    expect(isUserRateLimited("overpass", "user-b", now)).toBe(false);
    expect(isUserRateLimited("geocode", "user-a", now)).toBe(false);
  });

  it("OCR has both an hourly and a daily cap", () => {
    expect(RATE_LIMITS.ocrHourly.maxCalls).toBeLessThanOrEqual(RATE_LIMITS.ocrDaily.maxCalls);
    expect(RATE_LIMITS.ocrDaily.windowMs).toBe(24 * 60 * 60 * 1000);
    const t0 = 10_000_000;
    // פיזור לאורך היום כך שהמגבלה השעתית לא נוגעת — רק היומית חוסמת.
    for (let i = 0; i < RATE_LIMITS.ocrDaily.maxCalls; i++) {
      expect(isUserRateLimited("ocrDaily", "user-a", t0 + i * 60_000)).toBe(false);
    }
    expect(isUserRateLimited("ocrDaily", "user-a", t0 + RATE_LIMITS.ocrDaily.maxCalls * 60_000)).toBe(true);
  });

  it("the key store itself stays bounded (expired buckets are swept)", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 10_000; i++) isRateLimited(`old-${i}`, 5, 1000, t0);
    expect(rateLimitKeyCountForTests()).toBe(10_000);
    isRateLimited("new-key", 5, 1000, t0 + 5000);
    expect(rateLimitKeyCountForTests()).toBe(1);
  });
});
