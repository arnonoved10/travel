"use client";

import { useEffect, useState } from "react";
import { ScreenShell, ScreenHeader, Card, WeatherSunIcon, ThermometerIcon, WindIcon, DropletIcon, COLOR, SPACE } from "../design-system";
import type { DemoWeatherResult } from "../actions";
import { fetchWeather, destinationHour } from "../weather-client";
import { fetchWithRetries, placeDisplayName, resolvePlaceCoords } from "../place-weather";
import { tripPlaceFor } from "../trip-place";
import { activeTrip } from "../trips-data";
import { loadStops } from "../trip-content";
import { today } from "../wallet-data";
import { formatTemperature, useTemperatureUnit, type TemperatureUnit } from "../temperature";

/** מסך "מזג אוויר והתראות" (25) — מזג-אוויר אמיתי (Open-Meteo) למקום של
 * הטיול הפעיל היום, והתראות שנגזרות מהתחזית עצמה (חום/גשם/רוח). */

export default function WeatherScreen() {
  const tempUnit = useTemperatureUnit();
  const fmtTemp = (c: number | null | undefined) => formatTemperature(c, tempUnit);
  const [weather, setWeather] = useState<{ status: "loading" | "success" | "error" | "none"; data: DemoWeatherResult | null }>({ status: "loading", data: null });
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);

  useEffect(() => {
    const trip = activeTrip();
    if (!trip) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount; no active trip = nothing to fetch
      setWeather({ status: "none", data: null });
      return;
    }
    const place = tripPlaceFor(trip, loadStops(trip.id), today());
    setPlaceLabel(placeDisplayName(place));
    let cancelled = false;
    (async () => {
      const coords = await resolvePlaceCoords(place);
      const res = coords ? await fetchWithRetries(() => fetchWeather(coords)) : null;
      if (!cancelled) setWeather({ status: res ? "success" : "error", data: res });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const alerts = weatherAlerts(weather.data, tempUnit);

  return (
    <ScreenShell>
      <ScreenHeader title="מזג אוויר והתראות" subtitle={placeLabel ?? (weather.status === "none" ? "אין טיול פעיל" : "")} />

      <Card style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontSize: "34px", fontWeight: 700, color: COLOR.textPrimary }}>{fmtTemp(weather.data?.temperatureC)}</div>
          <div style={{ fontSize: "12px", color: COLOR.textSecondary }}>{weather.data?.condition ?? (weather.status === "loading" ? "טוען..." : weather.status === "none" ? "צרו טיול כדי לראות מזג אוויר ביעד" : "לא ניתן לאתר את מזג האוויר ביעד")}</div>
        </div>
        <WeatherSunIcon size={48} />
      </Card>

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <MiniStat icon={<DropletIcon />} label="לחות" value={weather.data?.humidityPercent != null ? `${weather.data.humidityPercent}%` : "—"} />
        <MiniStat icon={<WindIcon />} label="רוח" value={weather.data?.windSpeedKph != null ? `${Math.round(weather.data.windSpeedKph)} קמ"ש` : "—"} />
        <MiniStat icon={<ThermometerIcon />} label="מרגיש כמו" value={fmtTemp(weather.data?.feelsLikeC)} />
      </div>

      {weather.data?.hourly?.length ? (
        <div style={{ display: "flex", gap: SPACE.md, overflowX: "auto", paddingBottom: SPACE.xs }}>
          {weather.data.hourly.map((h) => (
            <div key={h.time} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px", flexShrink: 0 }}>
              <span style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>{destinationHour(h.time)}</span>
              <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{fmtTemp(h.temperatureC)}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div>
        <div style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.sm }}>התראות</div>
        <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
          {alerts.length === 0 ? (
            <Card style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>{weather.status === "success" ? "אין התראות מזג אוויר להיום" : "אין נתוני תחזית"}</Card>
          ) : (
            alerts.map((text) => (
              <Card key={text} style={{ borderColor: `${COLOR.warning}55`, display: "flex", alignItems: "center", gap: SPACE.sm }}>
                <span role="status" style={{ fontSize: "12.5px", color: COLOR.warning }}>{text}</span>
              </Card>
            ))
          )}
        </div>
      </div>
    </ScreenShell>
  );
}

function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "4px", padding: "10px" }}>
      {icon}
      <span style={{ fontSize: "10px", color: COLOR.textSecondary }}>{label}</span>
      <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{value}</span>
    </Card>
  );
}

/** התראות שנגזרות מהתחזית האמיתית של היום — לא טקסט קבוע. */
function weatherAlerts(d: DemoWeatherResult | null, unit: TemperatureUnit): string[] {
  if (!d) return [];
  const out: string[] = [];
  const max = d.maxTemperatureC ?? d.temperatureC;
  if (max != null && max >= 35) out.push(`חום קיצוני — עד ${formatTemperature(max, unit)} היום`);
  const min = d.minTemperatureC ?? d.temperatureC;
  if (min != null && min <= 0) out.push(`קרה — עד ${formatTemperature(min, unit)} היום`);
  if ((d.precipitationProbabilityPercent ?? 0) >= 60) out.push(`סיכוי גבוה לגשם (${d.precipitationProbabilityPercent}%)`);
  if ((d.windSpeedKph ?? 0) >= 50) out.push(`רוח חזקה (${Math.round(d.windSpeedKph ?? 0)} קמ"ש)`);
  return out;
}
