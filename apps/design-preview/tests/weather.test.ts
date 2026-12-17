import { afterEach, describe, expect, it, vi } from "vitest";
import { destinationHour, destinationTime } from "../app/weather-client";
import { OpenMeteoWeatherProvider } from "../lib/providers/open-meteo-provider";

describe("destinationTime", () => {
  it("keeps the destination's local clock, ignoring the device timezone", () => {
    expect(destinationTime("2026-12-17T14:00:00+01:00")).toBe("14:00");
    expect(destinationTime("2026-12-17T07:31")).toBe("07:31");
    expect(destinationHour("2026-12-17T23:00:00-05:00")).toBe("23");
  });
  it("returns a dash for garbage", () => {
    expect(destinationTime("not a date")).toBe("—");
  });
});

function omResponse(currentTime: string) {
  const time = Array.from({ length: 24 }, (_, h) => `2026-12-17T${String(h).padStart(2, "0")}:00`);
  return {
    timezone: "Europe/Rome",
    utc_offset_seconds: 3600,
    current: { time: currentTime, temperature_2m: 12, apparent_temperature: 11, relative_humidity_2m: 70, weather_code: 3, wind_speed_10m: 4, wind_direction_10m: 0 },
    hourly: { time, temperature_2m: time.map((_, i) => i), precipitation_probability: time.map(() => 0), weather_code: time.map(() => 3) },
    daily: { time: ["2026-12-17"], temperature_2m_max: [15], temperature_2m_min: [5], weather_code: [3], precipitation_probability_max: [0], uv_index_max: [1], sunrise: ["2026-12-17T07:31"], sunset: ["2026-12-17T16:40"] },
  };
}

describe("OpenMeteoWeatherProvider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hourly forecast starts at the current destination hour, not midnight", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(omResponse("2026-12-17T14:15")))));
    const p = new OpenMeteoWeatherProvider();
    const hours = await p.getHourlyForecast({ lat: 41.9, lng: 12.5 }, { hours: 3 });
    expect(hours.map((h) => h.temperatureC)).toEqual([14, 15, 16]);
  });

  it("does not keep a failed request in the cache", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValue(new Response(JSON.stringify(omResponse("2026-12-17T10:00"))));
    vi.stubGlobal("fetch", fetchMock);
    const p = new OpenMeteoWeatherProvider();
    await expect(p.getCurrentConditions({ lat: 41.9, lng: 12.5 })).rejects.toThrow();
    const ok = await p.getCurrentConditions({ lat: 41.9, lng: 12.5 });
    expect(ok.temperatureC).toBe(12);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
