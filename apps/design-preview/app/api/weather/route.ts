import { NextResponse } from "next/server";
import { openMeteoWeatherProvider } from "../../../lib/providers/open-meteo-provider";
import { getAuthorizedUserId, isUserRateLimited } from "../../../lib/auth-guard";

/**
 * מזג-אוויר אמיתי (Open-Meteo) — Route Handler רגיל, לא server action.
 * נמצא ונתפס בבדיקה מול production: אותה קריאה בדיוק, מול אותו ספק, עובדת
 * באופן עקבי (100% מהניסיונות) כשקוראים לה כ-Route Handler רגיל, אך נכשלת
 * לעיתים קרובות (מוחזר null בלי חריגה) כש-getDemoWeatherAction נקראת
 * כ-server action מרכיב-לקוח — נראה ספציפי למנגנון-הזימון של server
 * actions ב-Vercel, לא לספק/לרשת/לקוד עצמו (אומת ישירות: getRatesToILS,
 * server action באותו קובץ ובאותה שיטה, לא נכשל אף פעם באותן בדיקות).
 * getDemoWeatherAction הוסרה מ-app/actions.ts לטובת המסלול הזה בלבד.
 */

export async function GET(request: Request) {
  const userId = await getAuthorizedUserId();
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (isUserRateLimited("weather", userId)) {
    return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "Retry-After": "60" } });
  }

  const { searchParams } = new URL(request.url);
  const latParam = searchParams.get("lat");
  const lngParam = searchParams.get("lng");
  // אין ברירת-מחדל של עיר קבועה: בלי מיקום תקין — 400, והלקוח מציג "לא ידוע".
  if (!latParam || !lngParam) {
    return NextResponse.json({ error: "missing coordinates" }, { status: 400 });
  }
  const lat = Number(latParam);
  const lng = Number(lngParam);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ error: "invalid coordinates" }, { status: 400 });
  }
  const coords = { lat, lng };

  try {
    const [current, daily, hourly] = await Promise.all([
      openMeteoWeatherProvider.getCurrentConditions(coords),
      openMeteoWeatherProvider.getDailyForecast(coords, { days: 1 }),
      openMeteoWeatherProvider.getHourlyForecast(coords, { hours: 6 }),
    ]);
    return NextResponse.json({
      temperatureC: current.temperatureC,
      feelsLikeC: current.feelsLikeC,
      minTemperatureC: daily[0]?.minTemperatureC ?? null,
      maxTemperatureC: daily[0]?.maxTemperatureC ?? null,
      condition: current.condition,
      precipitationProbabilityPercent: daily[0]?.precipitationProbabilityPercent ?? null,
      humidityPercent: current.humidityPercent,
      windSpeedKph: current.windSpeedKph,
      sunrise: daily[0]?.sunrise ?? null,
      sunset: daily[0]?.sunset ?? null,
      hourly: hourly.map((h) => ({ time: h.forecastAt, temperatureC: h.temperatureC, condition: h.condition, precipitationProbabilityPercent: h.precipitationProbabilityPercent })),
      provider: current.provider,
      // אזור-הזמן (IANA) של הנקודה, כפי ש-Open-Meteo מחזיר עם timezone=auto — לשעון-העולם בדף הבית.
      timezone: current.timezone ?? null,
    });
  } catch {
    return NextResponse.json(null);
  }
}
