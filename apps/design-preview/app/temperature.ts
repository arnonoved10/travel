"use client";
import { useEffect, useState } from "react";
import { loadJSON, SK } from "./wallet-data";

export type TemperatureUnit = "C" | "F";

/** ממיר טמפרטורה בצלזיוס (כפי שמגיעה משירות מזג האוויר) למחרוזת תצוגה
 * ביחידה שנבחרה בהגדרות. null/undefined → "—". */
export function formatTemperature(celsius: number | null | undefined, unit: TemperatureUnit): string {
  if (celsius == null || !Number.isFinite(celsius)) return "—";
  const value = unit === "F" ? celsius * 1.8 + 32 : celsius;
  return `${Math.round(value)}°`;
}

export function readTemperatureUnit(): TemperatureUnit {
  const s = loadJSON<{ temperatureUnit?: unknown }>(SK.settings, {});
  return s && s.temperatureUnit === "F" ? "F" : "C";
}

/** יחידת הטמפרטורה מההגדרות. מתחיל ב-C (כמו בשרת) ונקרא אחרי הטעינה כדי
 * לא לשבור את התאמת התצוגה בין השרת לדפדפן. */
export function useTemperatureUnit(): TemperatureUnit {
  const [unit, setUnit] = useState<TemperatureUnit>("C");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setUnit(readTemperatureUnit());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SK.settings) setUnit(readTemperatureUnit());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return unit;
}

/** קיצור: מחזיר פונקציית תצוגה לפי היחידה שבהגדרות. */
export function useTemperatureFormatter(): (celsius: number | null | undefined) => string {
  const unit = useTemperatureUnit();
  return (c) => formatTemperature(c, unit);
}
