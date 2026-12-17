import { describe, expect, it } from "vitest";
import { timeZoneForCountry, resolveTripTimeZone, isValidTimeZone } from "../app/country-timezones";
import { tripPlaceFor } from "../app/trip-place";
import { hotelNightsFromBookings, nightsBetween } from "../app/wallet-data";
import { EMERGENCY_NUMBERS } from "../app/emergency-numbers";
import type { TripStop } from "../app/trip-content";

function stop(p: Partial<TripStop> & Pick<TripStop, "id" | "city" | "startDate" | "endDate">): TripStop {
  return { countryCode: "IT", transportToNext: "", ...p };
}

describe("timeZoneForCountry", () => {
  it("covers every country in the emergency-numbers table with a valid IANA zone", () => {
    for (const code of Object.keys(EMERGENCY_NUMBERS)) {
      const tz = timeZoneForCountry(code);
      expect(tz, code).not.toBeNull();
      expect(() => new Intl.DateTimeFormat("en-US", { timeZone: tz! })).not.toThrow();
    }
  });
  it("single-zone countries ignore longitude", () => {
    expect(timeZoneForCountry("it")).toBe("Europe/Rome");
    expect(timeZoneForCountry("TH", 100)).toBe("Asia/Bangkok");
  });
  it("multi-zone countries: capital by default, nearest by longitude otherwise", () => {
    expect(timeZoneForCountry("US")).toBe("America/New_York");
    expect(timeZoneForCountry("US", -122.4)).toBe("America/Los_Angeles"); // San Francisco
    expect(timeZoneForCountry("AU", 115.9)).toBe("Australia/Perth");
    expect(timeZoneForCountry("ID", 115.2)).toBe("Asia/Makassar"); // Bali
  });
  it("unknown country → null", () => {
    expect(timeZoneForCountry("XX")).toBeNull();
    expect(timeZoneForCountry(null)).toBeNull();
  });
});

describe("tripPlaceFor", () => {
  const stops = [
    stop({ id: "b", city: "פירנצה", startDate: "2026-12-10", endDate: "2026-12-12", lat: 43.77, lon: 11.25 }),
    stop({ id: "a", city: "רומא", startDate: "2026-12-05", endDate: "2026-12-08", lat: 41.9, lon: 12.5 }),
  ];
  it("today inside a stop → that stop", () => {
    expect(tripPlaceFor({ countryCode: "IT" }, stops, "2026-12-11")).toEqual({ city: "פירנצה", countryCode: "IT", lat: 43.77, lon: 11.25 });
  });
  it("before the trip → first stop; gap day → next stop; after → last", () => {
    expect(tripPlaceFor({ countryCode: "IT" }, stops, "2026-11-01").city).toBe("רומא");
    expect(tripPlaceFor({ countryCode: "IT" }, stops, "2026-12-09").city).toBe("פירנצה");
    expect(tripPlaceFor({ countryCode: "IT" }, stops, "2027-01-01").city).toBe("פירנצה");
  });
  it("no stops → trip country only", () => {
    expect(tripPlaceFor({ countryCode: "JP" }, [], "2026-12-11")).toEqual({ city: null, countryCode: "JP" });
  });
  it("stop without coords → no lat/lon (caller geocodes)", () => {
    const p = tripPlaceFor({ countryCode: "IT" }, [stop({ id: "c", city: "מילאנו", startDate: "2026-12-01", endDate: "2026-12-31" })], "2026-12-11");
    expect(p.lat).toBeUndefined();
  });
});

describe("hotel nights from bookings", () => {
  it("nightsBetween", () => {
    expect(nightsBetween("2026-12-01", "2026-12-07")).toBe(6);
    expect(nightsBetween("2026-12-01", undefined)).toBe(0);
  });
  it("uses each linked booking's own nights once, ignores unlinked/cancelled", () => {
    const bookings = [
      { id: "h1", category: "hotel", checkIn: "2026-12-01", checkOut: "2026-12-07", status: "confirmed" },
      { id: "h2", category: "hotel", checkIn: "2026-12-07", checkOut: "2026-12-09", status: "cancelled" },
    ];
    const res = hotelNightsFromBookings(
      [
        { category: "מלון", bookingId: "h1" },
        { category: "מלון", bookingId: "h1" },
        { category: "מלון", bookingId: "h2" },
        { category: "מלון" },
        { category: "מסעדות", bookingId: "h1" },
      ],
      bookings,
    );
    expect(res.nights).toBe(6);
    expect([...res.bookingIds]).toEqual(["h1"]);
  });
});

describe("resolveTripTimeZone (provider zone first, table as fallback)", () => {
  it("uses the IANA zone from the weather provider when valid", () => {
    expect(resolveTripTimeZone("America/New_York", "US", -81.4)).toBe("America/New_York"); // Orlando
    expect(resolveTripTimeZone("America/Phoenix", "US", -112.1)).toBe("America/Phoenix"); // no DST
  });
  it("falls back to the country table when the provider zone is missing/invalid/UTC", () => {
    expect(resolveTripTimeZone(null, "IT")).toBe("Europe/Rome");
    expect(resolveTripTimeZone("Not/AZone", "IT")).toBe("Europe/Rome");
    expect(resolveTripTimeZone("GMT", "JP")).toBe("Asia/Tokyo");
    expect(isValidTimeZone("Europe/Rome")).toBe(true);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("tripPlaceFor on a transfer day", () => {
  it("the next stop wins when one stop ends the day the next starts", () => {
    const stops = [
      stop({ id: "a", city: "רומא", startDate: "2026-12-05", endDate: "2026-12-08" }),
      stop({ id: "b", city: "פירנצה", startDate: "2026-12-08", endDate: "2026-12-10" }),
    ];
    expect(tripPlaceFor({ countryCode: "IT" }, stops, "2026-12-08").city).toBe("פירנצה");
    expect(tripPlaceFor({ countryCode: "IT" }, stops, "2026-12-07").city).toBe("רומא");
  });
});
