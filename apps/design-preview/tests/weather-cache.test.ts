import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_CACHE_ENTRIES, OpenMeteoWeatherProvider } from "../lib/providers/open-meteo-provider";

function okResponse() {
  return new Response(
    JSON.stringify({
      timezone: "Europe/Rome",
      current: { time: "2026-12-17T10:00", temperature_2m: 12, apparent_temperature: 11, relative_humidity_2m: 70, weather_code: 3, wind_speed_10m: 4, wind_direction_10m: 0 },
    }),
  );
}

describe("OpenMeteoWeatherProvider cache bound (M1)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("never holds more than MAX_CACHE_ENTRIES locations", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okResponse()));
    const p = new OpenMeteoWeatherProvider();
    for (let i = 0; i < MAX_CACHE_ENTRIES + 50; i++) {
      await p.getCurrentConditions({ lat: (i % 170) - 85 + 0.01 * Math.floor(i / 170), lng: 10 });
    }
    expect(p.cacheSize).toBeLessThanOrEqual(MAX_CACHE_ENTRIES);
  });

  it("evicts the least recently used entry, not a recently read one", async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchMock);
    const p = new OpenMeteoWeatherProvider();
    const first = { lat: 0, lng: 0 };
    await p.getCurrentConditions(first);
    for (let i = 1; i < MAX_CACHE_ENTRIES; i++) {
      await p.getCurrentConditions({ lat: 1, lng: i * 0.1 });
      // "first" נקרא שוב כל הזמן — צריך להישאר במטמון.
      if (i % 50 === 0) await p.getCurrentConditions(first);
    }
    await p.getCurrentConditions(first);
    await p.getCurrentConditions({ lat: 2, lng: 2 }); // דוחף אחד החוצה
    const callsBefore = fetchMock.mock.calls.length;
    await p.getCurrentConditions(first);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("drops expired entries before evicting live ones", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
    vi.stubGlobal("fetch", vi.fn(async () => okResponse()));
    const p = new OpenMeteoWeatherProvider();
    for (let i = 0; i < MAX_CACHE_ENTRIES; i++) await p.getCurrentConditions({ lat: 3, lng: i * 0.1 });
    vi.setSystemTime(new Date("2026-12-18T10:30:00Z")); // אחרי TTL של 10 דקות
    await p.getCurrentConditions({ lat: 4, lng: 4 });
    expect(p.cacheSize).toBe(1);
  });
});
