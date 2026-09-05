"use client";

import { loadJSON, saveJSON, tripScopedKey, nextId } from "../wallet-data";

/**
 * העדפות-תכנון חדשות למסך המפה בלבד (נקודת-התחלה/סיום לכל יום, עדיפות
 * חובה/גמיש/ניתן-לוותר לכל נקודה, וגרסאות-מסלול שמורות) — נתון שלא קיים
 * היום ב-TripStop/TripActivity (trip-content.ts המשותף), ולכן נשמר כאן,
 * בקובץ נפרד בתוך תיקיית המפה, דרך אותם loadJSON/saveJSON/tripScopedKey
 * הקיימים (לא נוגע בהם, רק קורא/כותב איתם מפתח חדש משלו) — בדיוק לפי
 * ההנחיה: "אם נדרש רכיב חדש, צור אותו בתוך תיקיית המפה בלבד".
 */

export type PointPriority = "must" | "flexible" | "skip";

export interface DayRoutePrefs {
  /** מזהה-הנקודה שנבחרה כהתחלה/סיום ליום הזה — יכול להיות תחנה
   * ("stop-<id>"), פעילות (מזהה-הפעילות עצמו), או ערך-מיוחד ("current" =
   * מיקום נוכחי אמיתי, או "custom:<טקסט חופשי>" לכתובת שהמשתמש הקליד). */
  startPointId?: string;
  endPointId?: string;
  priorities?: Record<string, PointPriority>;
}

const SK_DAY_PREFS = "design-preview-map-day-prefs-v1";

function loadAllDayPrefs(tripId: string): Record<string, DayRoutePrefs> {
  return loadJSON(tripScopedKey(SK_DAY_PREFS, tripId), {});
}
export function loadDayRoutePrefs(tripId: string, dayKey: string): DayRoutePrefs {
  return loadAllDayPrefs(tripId)[dayKey] ?? {};
}
export function saveDayRoutePrefs(tripId: string, dayKey: string, patch: Partial<DayRoutePrefs>): DayRoutePrefs {
  const all = loadAllDayPrefs(tripId);
  const updated: DayRoutePrefs = { ...(all[dayKey] ?? {}), ...patch };
  all[dayKey] = updated;
  saveJSON(tripScopedKey(SK_DAY_PREFS, tripId), all);
  return updated;
}
export function setPointPriority(tripId: string, dayKey: string, pointId: string, priority: PointPriority | null): DayRoutePrefs {
  const current = loadDayRoutePrefs(tripId, dayKey);
  const priorities = { ...(current.priorities ?? {}) };
  if (priority) priorities[pointId] = priority;
  else delete priorities[pointId];
  return saveDayRoutePrefs(tripId, dayKey, { priorities });
}

/**
 * גרסאות-מסלול שמורות ליום — "שמור מצב נוכחי בשם, חזור אליו אחר-כך" —
 * גרסה מצומצמת של היסטוריית-גרסאות/השוואה (לא מערכת-גרסאות מלאה, אלא
 * צילום-מצב פשוט של סדר-הנקודות). שחזור-גרסה משתמש ב-reorderActivitiesForDate
 * הקיים ב-trip-content.ts (לא כפילות-לוגיקה).
 */
export interface RouteVersion {
  id: string;
  label: string;
  createdAt: string;
  orderedIds: string[];
}
const SK_VERSIONS = "design-preview-map-route-versions-v1";

function loadAllVersions(tripId: string): Record<string, RouteVersion[]> {
  return loadJSON(tripScopedKey(SK_VERSIONS, tripId), {});
}
export function loadRouteVersions(tripId: string, dayKey: string): RouteVersion[] {
  return loadAllVersions(tripId)[dayKey] ?? [];
}
export function saveRouteVersion(tripId: string, dayKey: string, label: string, orderedIds: string[]): RouteVersion {
  const all = loadAllVersions(tripId);
  const version: RouteVersion = { id: nextId("ver"), label, createdAt: new Date().toISOString(), orderedIds };
  all[dayKey] = [version, ...(all[dayKey] ?? [])].slice(0, 10);
  saveJSON(tripScopedKey(SK_VERSIONS, tripId), all);
  return version;
}
export function deleteRouteVersion(tripId: string, dayKey: string, versionId: string) {
  const all = loadAllVersions(tripId);
  all[dayKey] = (all[dayKey] ?? []).filter((v) => v.id !== versionId);
  saveJSON(tripScopedKey(SK_VERSIONS, tripId), all);
}
