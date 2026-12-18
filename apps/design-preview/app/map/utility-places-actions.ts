"use server";

import { getAuthorizedUserId, isUserRateLimited } from "../../lib/auth-guard";
import { clampRadiusMultiplier, filterAllowed, formatCoord, isValidLat, isValidLng } from "../../lib/input-validation";

/**
 * מקומות-שירות אמיתיים (חניה/דלק/כספומט/בית-מרקחת/טעינת-רכב-חשמלי) דרך
 * Overpass — קובץ עצמאי לגמרי בתוך תיקיית המפה, לא נוגע ב-actions.ts
 * המשותף (ששם כבר יש nearbyPlacesAction לחמש קטגוריות אחרות: קפה/מסעדה/
 * בר/תצפית/אטרקציה, בשימוש גם ב-StopEditSheet). אותו מקור-נתונים בדיוק
 * (OpenStreetMap, ללא מפתח), רק קטגוריות שונות למסך-המפה בלבד.
 *
 * מחזיר גם שעות-פתיחה/טלפון/אתר **רק כשהתג קיים בפועל ב-OSM** — לא ממציא
 * "08:00-18:00" כברירת-מחדל. כשאין תג, השדה חסר (undefined) והצד-הקורא
 * חייב להציג "לא ידוע", לא נתון מזויף.
 */

export type UtilityPlaceCategory = "parking" | "fuel" | "atm" | "pharmacy" | "ev_charging" | "toilets";

export interface UtilityPlace {
  id: string;
  name: string;
  category: UtilityPlaceCategory;
  lat: number;
  lon: number;
  /** רק כשקיים תג opening_hours אמיתי ב-OSM עבור המקום הזה. */
  openingHours?: string;
  phone?: string;
  website?: string;
}

const BASE_RADIUS_M: Record<UtilityPlaceCategory, number> = {
  parking: 1500,
  fuel: 3000,
  atm: 1200,
  pharmacy: 1500,
  ev_charging: 5000,
  toilets: 1200,
};
const OVERPASS_QUERY: Record<UtilityPlaceCategory, string> = {
  parking: `node["amenity"="parking"](around:{r},{lat},{lon});`,
  fuel: `node["amenity"="fuel"](around:{r},{lat},{lon});`,
  atm: `node["amenity"="atm"](around:{r},{lat},{lon});`,
  pharmacy: `node["amenity"="pharmacy"](around:{r},{lat},{lon});`,
  ev_charging: `node["amenity"="charging_station"](around:{r},{lat},{lon});`,
  toilets: `node["amenity"="toilets"](around:{r},{lat},{lon});`,
};

const UTILITY_CATEGORIES = Object.keys(OVERPASS_QUERY) as UtilityPlaceCategory[];

const CATEGORY_TAG_MATCH: Record<UtilityPlaceCategory, string> = {
  parking: "parking",
  fuel: "fuel",
  atm: "atm",
  pharmacy: "pharmacy",
  ev_charging: "charging_station",
  toilets: "toilets",
};

/** ראו הערה זהה ב-actions.ts (nearbyPlacesAction): רדיוסים קטנים+timeout
 * נדיב-אך-סופי, כי Overpass החינמי-משותף לפעמים לא עונה בכלל תחת עומס —
 * עדיף רשימה ריקה על תקיעה של דקות. */
export async function nearbyUtilityPlacesAction(lat: number, lon: number, categories: UtilityPlaceCategory[], radiusMultiplier = 1): Promise<UtilityPlace[]> {
  // בדיקת קלט בזמן ריצה (הטיפוסים קיימים רק ב-TypeScript): כל ערך שנכנס
  // לטקסט שאילתת Overpass הוא מספר בטווח, קטגוריה מרשימת היתר או רדיוס מוגבל.
  if (!isValidLat(lat) || !isValidLng(lon)) return [];
  const safeCategories = filterAllowed(categories, UTILITY_CATEGORIES, UTILITY_CATEGORIES.length);
  if (safeCategories.length === 0) return [];
  const multiplier = clampRadiusMultiplier(radiusMultiplier);
  const userId = await getAuthorizedUserId();
  if (!userId || isUserRateLimited("overpass", userId)) return [];
  try {
    const latText = formatCoord(lat);
    const lonText = formatCoord(lon);
    const query = `[out:json][timeout:10];(${safeCategories
      .map((c) => OVERPASS_QUERY[c].replace(/{lat}/g, latText).replace(/{lon}/g, lonText).replace(/{r}/g, String(Math.round(BASE_RADIUS_M[c] * multiplier))))
      .join("")});out center 60;`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let res: Response;
    try {
      res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "text/plain", "User-Agent": "trip-master-design-preview/1.0 (demo, read-only)" },
        body: query,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return [];
    const data = await res.json();
    const elements: { id: number; lat: number; lon: number; tags?: Record<string, string> }[] = Array.isArray(data?.elements) ? data.elements : [];
    const results: UtilityPlace[] = [];
    for (const el of elements) {
      const tags = el.tags ?? {};
      if (el.lat == null || el.lon == null) continue;
      const category = (Object.keys(CATEGORY_TAG_MATCH) as UtilityPlaceCategory[]).find((c) => tags.amenity === CATEGORY_TAG_MATCH[c]);
      if (!category) continue;
      results.push({
        id: String(el.id),
        name: tags.name || tags.brand || CATEGORY_TAG_MATCH[category],
        category,
        lat: el.lat,
        lon: el.lon,
        openingHours: tags.opening_hours || undefined,
        phone: tags.phone || tags["contact:phone"] || undefined,
        website: tags.website || tags["contact:website"] || undefined,
      });
    }
    const perCategory = new Map<string, number>();
    return results.filter((p) => {
      const n = perCategory.get(p.category) ?? 0;
      if (n >= 8) return false;
      perCategory.set(p.category, n + 1);
      return true;
    });
  } catch {
    return [];
  }
}
