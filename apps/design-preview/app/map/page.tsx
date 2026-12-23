"use client";

import { useDialog } from "../use-dialog";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSafeBack } from "../use-safe-back";
import { useToast } from "../use-toast";
import { ToastBar } from "../toast-bar";
import { useSubmitLock } from "../use-submit-lock";
import { LEGACY_COLOR as COLOR, LegacyBottomNav as BottomNav, LEGACY_NAV_HEIGHT as NAV_HEIGHT } from "../route/legacy-shared";
import {
  loadStops,
  loadActivities,
  addStop,
  updateStop,
  deleteStop,
  saveActivity,
  deleteActivity,
  findActivity,
  sortActivities,
  reorderActivitiesForDate,
  optimizeActivityOrder,
  loadCustomMarkers,
  addCustomMarker,
  deleteCustomMarker,
  loadMarkerCategories,
  type TripStop,
  type TripActivity,
  type CustomMarker,
} from "../trip-content";
import { activeTrip, currentScopeTripId } from "../trips-data";
import { geocodeQueryAction, reverseGeocodePlaceAction, nearbyPlacesAction, type NearbyPlace } from "../actions";
import { nextId, nowTime, today, categoryColor } from "../wallet-data";
import { fetchWeather, destinationTime } from "../weather-client";
import { MapStopEditSheet as StopEditSheet } from "./stop-edit-sheet";
import { TripSwitcherPill } from "../trip-switcher";
import { useTemperatureFormatter } from "../temperature";
import type { MapPoint3D } from "./maplibre-map-inner";
import { haversineKm, totalRouteKm, estimatedMinutesForKm, formatKm, formatMinutes, type LatLon } from "./geo-utils";
import { loadDayRoutePrefs, saveDayRoutePrefs, setPointPriority, loadRouteVersions, saveRouteVersion, deleteRouteVersion, type PointPriority } from "./route-planning";
import { nearbyUtilityPlacesAction, type UtilityPlace, type UtilityPlaceCategory } from "./utility-places-actions";

/**
 * מסך "המפה שלי" — שודרג לפי מפרט מפורט + תמונת-ייחוס, בהיקף שמוגבל
 * במפורש לתיקיית app/map/ בלבד (לא נוגע בשום מסך/רכיב-משותף אחר).
 *
 * תיקון-מינוח חשוב: המנוע בפועל הוא MapLibre GL JS (אריחי-וקטור תלת-
 * ממדיים מ-OpenFreeMap, בלי מפתח API) — לא Leaflet. Leaflet היה מנוע ישן
 * שהוחלף כבר קודם (leaflet-map-inner.tsx כבר לא קיים בכלל בפרויקט). כל
 * יכולות-המפה האמיתיות (זום/גרירה/תלת-ממד/סמנים/קו-מסלול) נשמרו כמות
 * שהן — רק הממשק סביב המפה שודרג.
 *
 * נתונים-אמיתיים-בלבד (לפי דרישה מפורשת, ללא יוצא מן הכלל):
 * - מרחקים: Haversine אמיתי מקואורדינטות אמיתיות, מתויג במפורש "אווירי/
 *   משוער" — אין מנוע-ניתוב מחובר (לא Google/Mapbox/OSRM), בדיוק כמו
 *   ההחלטה הקודמת ב-optimizeActivityOrder (trip-content.ts).
 * - זמן-נסיעה: הערכה ממהירות-ממוצעת קבועה (geo-utils.ts) — לא נתון-תנועה/
 *   ניתוב אמיתי, מתויג ככזה בכל מקום שמוצג.
 * - שעות-פתיחה: רק כשקיים תג opening_hours אמיתי ב-OSM (Overpass) —
 *   כשאין, מוצג "לא ידוע", לא ממציא שעות.
 * - מזג-אוויר: אמיתי (Open-Meteo, דרך fetchWeather המשותף הקיים — אותו
 *   מקור בדיוק כמו /trips/[id]/plan).
 * - דירוגים/תמונות/מחירים: אין מקור-נתונים אמיתי בכלל באפליקציה הזו —
 *   לא מוצגים.
 * - "מיטוב מסלול": heuristic מרחק-קווי אמיתי (Haversine, שכן-קרוב-הבא),
 *   לא הצעת-בינה-מלאכותית — מוצג ככלי-חישוב, לא כ"AI".
 */

const MapLibreMap = dynamic(() => import("./maplibre-map-inner").then((m) => m.DesignPreviewMapLibre), {
  ssr: false,
  loading: () => (
    <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: COLOR.textSecondary, fontSize: "13px" }}>טוען מפה...</div>
  ),
});

const DAY_COLORS = ["#8a5adf", "#4f8fe0", "#43d6aa", "#f5a544", "#ef6f61", "#e0699a", "#c9a227", "#60a5fa"];
const ACTIVITY_COLOR = "#43d6aa";
const PICKED_COLOR = "#f4f6fb";
const START_COLOR = "#22c55e";
const END_COLOR = "#ef4444";

const POI_CATEGORY_COLOR: Record<NearbyPlace["category"], string> = {
  cafe: "#c9a227",
  restaurant: "#f5a544",
  bar: "#e0699a",
  viewpoint: "#4f8fe0",
  attraction: "#8a5adf",
};
const POI_CATEGORY_LABEL: Record<NearbyPlace["category"], string> = {
  cafe: "בית קפה",
  restaurant: "מסעדה",
  bar: "בר",
  viewpoint: "תצפית",
  attraction: "אטרקציה",
};
// אייקונים ויזואליים-בלבד (aria-hidden, לא חלק מהשם-הנגיש) — לא משנים את
// שם-הכפתור לצורכי בדיקות/נגישות שמסתמכות על הטקסט המדויק הקיים.
const POI_CATEGORY_ICON: Record<NearbyPlace["category"], string> = { cafe: "☕", restaurant: "🍽️", bar: "🍸", viewpoint: "🌄", attraction: "🎯" };
const UTILITY_CATEGORY_ICON: Record<UtilityPlaceCategory, string> = { parking: "🅿️", fuel: "⛽", atm: "🏧", pharmacy: "💊", ev_charging: "🔌", toilets: "🚻" };
const POI_ACTIVITY_CATEGORY: Record<NearbyPlace["category"], TripActivity["category"]> = {
  cafe: "אוכל",
  restaurant: "אוכל",
  bar: "אוכל",
  viewpoint: "אתר",
  attraction: "אתר",
};
const UTILITY_CATEGORY_LABEL: Record<UtilityPlaceCategory, string> = {
  parking: "חניה",
  fuel: "דלק",
  atm: "כספומט",
  pharmacy: "בית מרקחת",
  ev_charging: "טעינת רכב חשמלי",
  toilets: "שירותים",
};
const UTILITY_CATEGORY_COLOR: Record<UtilityPlaceCategory, string> = {
  parking: "#94a3b8",
  fuel: "#f59e0b",
  atm: "#22c55e",
  pharmacy: "#ef4444",
  ev_charging: "#06b6d4",
  toilets: "#a78bfa",
};
const PRIORITY_LABEL: Record<PointPriority, string> = { must: "חובה", flexible: "גמיש", skip: "ניתן לוותר" };
const PRIORITY_COLOR: Record<PointPriority, string> = { must: "#ef4444", flexible: "#f5a544", skip: "#94a3b8" };

// UTC בכוונה (לא new Date(iso) רגיל) — ר' הערה מקבילה בקבצים אחרים
// בקוד הזה: פענוח-מקומי + toISOString יכולים "לתקוע" תאריך באזורי-זמן
// עם היסט חיובי מ-UTC.
function addDaysStr(dateISO: string, n: number): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
function fmtRange(a: string, b: string): string {
  const fmt = (d: string) => new Date(d).toLocaleDateString("he-IL", { day: "numeric", month: "short" });
  return a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`;
}
function fmtShortDate(d: string): string {
  return new Date(d).toLocaleDateString("he-IL", { day: "numeric", month: "short" });
}
function fmtWeekday(d: string): string {
  return new Date(d).toLocaleDateString("he-IL", { weekday: "short" });
}
function utcDow(dateISO: string): number {
  const [y, m, d] = dateISO.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

/** שעת-יציאה מוצעת (משוער): שעת-ההגעה האמיתית (כפי שהוזנה) פחות זמן-
 * הנסיעה המשוער לקטע. לא נתון אמיתי — קריאה מכל מקום שבו נעשה בו שימוש
 * חייבת לתייג אותו "משוער", בדיוק כמו כל חישוב-מרחק/זמן אחר בקובץ הזה. */
function subtractMinutesFromTime(time: string, minutes: number): string | null {
  const m = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  let total = Number(m[1]) * 60 + Number(m[2]) - minutes;
  if (total < 0) total = (total % 1440) + 1440;
  const h = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** פרסר-הדגמה ל-opening_hours של OSM — תומך רק בתבנית הפשוטה "HH:MM-HH:MM"
 * (עם "; " בין כמה טווחים). תבניות מורכבות יותר (ימים ספציפיים, חגים)
 * מוחזרות "unknown" — לא מנחשים, מציגים "לא ניתן לפרש" במקום סטטוס שגוי. */
function isOpenNowFromTag(openingHours: string | undefined, at: Date): "open" | "closed" | "unknown" {
  if (!openingHours) return "unknown";
  const simple = openingHours.trim();
  const ranges = simple.split(";").map((s) => s.trim());
  const timeRange = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/;
  let matchedAny = false;
  for (const r of ranges) {
    const m = r.match(timeRange);
    if (!m) continue;
    matchedAny = true;
    const startMin = Number(m[1]) * 60 + Number(m[2]);
    const endMin = Number(m[3]) * 60 + Number(m[4]);
    const nowMin = at.getHours() * 60 + at.getMinutes();
    if (endMin > startMin ? nowMin >= startMin && nowMin < endMin : nowMin >= startMin || nowMin < endMin) return "open";
  }
  return matchedAny ? "closed" : "unknown";
}

interface PickedLocation {
  lat: number;
  lon: number;
  city: string;
  countryCode: string;
  displayName: string;
}

type ViewMode = "trip" | "days" | "recommendations";

export default function MapPreviewScreen() {
  const router = useRouter();
  const goBack = useSafeBack();
  const [checked, setChecked] = useState(false);
  const [tripId, setTripId] = useState<string | null>(null);
  const [stops, setStops] = useState<TripStop[]>([]);
  const [activities, setActivities] = useState<Record<string, TripActivity[]>>({});
  const [viewMode, setViewMode] = useState<ViewMode>("trip");
  const [selectedDays, setSelectedDays] = useState<Set<string>>(new Set());
  const [pitch, setPitch] = useState(55);
  const [fitSignal, setFitSignal] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [highlightedDay, setHighlightedDay] = useState<string | null>(null);
  const [editingStop, setEditingStop] = useState<{ mode: "add" | "edit"; stop: TripStop | null } | null>(null);
  const [backfilling, setBackfilling] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [pickedLocation, setPickedLocation] = useState<PickedLocation | null>(null);
  const [pickingLoading, setPickingLoading] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(true);
  // כפתור "סינון" בטור-הצד: פותח פאנל-קטגוריות קטן ומדליק תצוגת-מקומות
  // אמיתיים על המפה גם מחוץ למצב "המלצות" (לא רק בתוך הטאב הייעודי) — לא
  // משנה את ברירת-המחדל למי שלא לוחץ עליו בכלל.
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [mapFilterActive, setMapFilterActive] = useState(false);
  const [allDaysListOpen, setAllDaysListOpen] = useState(false);
  // "אין תוצאות" במצב המלצות — פעולות אמיתיות (לא רק כפתורי-דמה):
  // widenSearch מוסיף דגימה אמיתית בכמה נקודות סביב המרכז (ולא רק
  // רדיוס-קבוע יחיד), useRouteCenterForSearch מחליף את נקודת-הבסיס
  // ל"מרכז-כובד" אמיתי של כל המסלול, retryTick מכריח refetch אמיתי.
  const [widenSearch, setWidenSearch] = useState(false);
  const [useRouteCenterForSearch, setUseRouteCenterForSearch] = useState(false);
  const [searchRetryTick, setSearchRetryTick] = useState(0);

  // המלצות (מסך-נפרד עכשיו, לא toggle בתוך יום) — 5 הקטגוריות הקיימות
  // (Overpass, כמו StopEditSheet) + 6 קטגוריות-שירות חדשות (קובץ עצמאי
  // בתיקיית המפה, לא נוגע ב-actions.ts המשותף).
  const [recommendedPlaces, setRecommendedPlaces] = useState<NearbyPlace[]>([]);
  const [utilityPlaces, setUtilityPlaces] = useState<UtilityPlace[]>([]);
  const [loadingRecommendations, setLoadingRecommendations] = useState(false);
  const [activeCategories, setActiveCategories] = useState<Set<NearbyPlace["category"] | UtilityPlaceCategory>>(new Set(["cafe", "restaurant", "attraction"]));
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [pendingPoiAdd, setPendingPoiAdd] = useState<NearbyPlace | null>(null);
  // לחיצה כפולה על "הוספה ליום" לא תיצור שתי פעילויות; משתחרר בבחירת מקום חדש.
  const poiAddLock = useSubmitLock();
  const [pendingUtilityView, setPendingUtilityView] = useState<UtilityPlace | null>(null);

  const [customMarkers, setCustomMarkers] = useState<CustomMarker[]>([]);
  const [markerCategories, setMarkerCategories] = useState<string[]>([]);
  const [addingCustomMarker, setAddingCustomMarker] = useState(false);
  const [customMarkerLabel, setCustomMarkerLabel] = useState("");
  const [customMarkerCategory, setCustomMarkerCategory] = useState("");
  const [selectedCustomMarker, setSelectedCustomMarker] = useState<CustomMarker | null>(null);

  // נקודות-התחלה/סיום + עדיפויות + גרסאות-שמורות — רק ליום-בודד (ר' תיעוד
  // route-planning.ts: "לכל יום" = יום אחד, לא צירוף-ימים).
  const [dayPrefsVersion, setDayPrefsVersion] = useState(0);
  const [editingEndpointFor, setEditingEndpointFor] = useState<"start" | "end" | null>(null);
  const [endpointSearch, setEndpointSearch] = useState("");
  const [endpointSearchLoading, setEndpointSearchLoading] = useState(false);
  const [savingVersion, setSavingVersion] = useState(false);
  const saveVersionDialogRef = useDialog(() => setSavingVersion(false), savingVersion);
  const [versionLabel, setVersionLabel] = useState("");
  const fmtTemp = useTemperatureFormatter();
  const { toast: locationToast, showToast: showLocationToast } = useToast();
  const [weather, setWeather] = useState<{ status: "idle" | "loading" | "success" | "error"; data: Awaited<ReturnType<typeof fetchWeather>> }>({ status: "idle", data: null });

  const [scopedTripId] = useState(() => currentScopeTripId());

  function requestUserLocation(fitAfter: boolean) {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      if (fitAfter) showLocationToast("הדפדפן הזה אינו תומך באיתור מיקום");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        if (fitAfter) setFitSignal((v) => v + 1);
      },
      (err) => {
        // רק כשהמשתמש לחץ בעצמו על "המיקום שלי" — לא בבדיקה השקטה בטעינת המסך.
        if (!fitAfter) return;
        showLocationToast(
          err.code === err.PERMISSION_DENIED
            ? "ההרשאה לאיתור מיקום נדחתה. כדי לראות את המיקום שלך במפה, יש לאפשר גישה למיקום בהגדרות הדפדפן ולנסות שוב."
            : "לא הצלחנו לאתר את המיקום שלך כרגע. נסו שוב בעוד רגע.",
        );
      },
      { timeout: 10000 },
    );
  }

  function reload() {
    setStops(loadStops(scopedTripId));
    setActivities(loadActivities(scopedTripId));
    setCustomMarkers(loadCustomMarkers(scopedTripId));
    setMarkerCategories(loadMarkerCategories());
    setDayPrefsVersion((v) => v + 1);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setTripId(activeTrip()?.id ?? null);
    reload();
    setChecked(true);
    // בלי חלון הרשאה בכניסה למסך: המיקום נלקח אוטומטית רק אם ההרשאה כבר ניתנה.
    // אחרת הדפדפן שואל רק כשהמשתמש לוחץ על "המיקום שלי" — כלומר בהקשר ברור.
    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((status) => {
          if (status.state === "granted") requestUserLocation(false);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function backfill() {
      const missing = loadStops(scopedTripId).filter((s) => s.lat == null || s.lon == null);
      if (missing.length === 0) return;
      setBackfilling(true);
      for (const s of missing) {
        if (cancelled) return;
        const geo = await geocodeQueryAction(s.city, s.countryCode);
        if (geo && !cancelled) updateStop(scopedTripId, s.id, { lat: geo.lat, lon: geo.lon });
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (!cancelled) {
        reload();
        setBackfilling(false);
      }
    }
    backfill();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops.length]);

  // מתמקד-מחדש על כל שינוי אמיתי בקבוצת-הנקודות המוצגת — לא רק מעבר בין
  // כל-הטיול/הימים-שלי/המלצות, אלא גם בין יום ליום (או כמה-ימים) בתוך
  // "הימים שלי" — לפי דרישה מפורשת שלא להישאר על תצוגה רחבה (כל אסיה)
  // כשבפועל נבחר אזור מצומצם.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- bump a fit-to-bounds signal for the external MapLibre map when the selection changes
    setFitSignal((v) => v + 1);
    setSelectedId(null);
    setHighlightedDay(null);
    setPendingPoiAdd(null);
    setPendingUtilityView(null);
    setSelectedCustomMarker(null);
  }, [viewMode, selectedDays]);

  const sortedStops = useMemo(() => [...stops].sort((a, b) => (a.startDate < b.startDate ? -1 : 1)), [stops]);
  const stopsWithCoords = sortedStops.filter((s) => s.lat != null && s.lon != null);

  const tripStart = sortedStops[0]?.startDate ?? null;
  const tripEnd = sortedStops.reduce<string | null>((max, s) => (max == null || s.endDate > max ? s.endDate : max), null);
  const allDays = useMemo(() => {
    if (!tripStart || !tripEnd) return [];
    const days: string[] = [];
    for (let d = tripStart; d <= tripEnd; d = addDaysStr(d, 1)) days.push(d);
    return days;
  }, [tripStart, tripEnd]);

  function dayColor(d: string): string {
    const idx = allDays.indexOf(d);
    return DAY_COLORS[(idx === -1 ? 0 : idx) % DAY_COLORS.length]!;
  }

  const selectedDaysSorted = useMemo(() => [...selectedDays].sort(), [selectedDays]);
  // רצוף-בלוח-השנה (לא רק "עוקב במערך") — לפי הבקשה: "כאשר נבחרו ימים
  // רצופים, הצג את הטווח; כאשר לא רצופים, הצג את מספרי הימים".
  const selectedIsContiguous = useMemo(() => {
    if (selectedDaysSorted.length <= 1) return true;
    for (let i = 1; i < selectedDaysSorted.length; i++) {
      if (addDaysStr(selectedDaysSorted[i - 1]!, 1) !== selectedDaysSorted[i]) return false;
    }
    return true;
  }, [selectedDaysSorted]);
  const selectedDaysLabel = useMemo(() => {
    if (selectedDaysSorted.length === 0) return "לא נבחרו ימים";
    if (selectedIsContiguous) return fmtRange(selectedDaysSorted[0]!, selectedDaysSorted[selectedDaysSorted.length - 1]!);
    return selectedDaysSorted.map((d) => `יום ${allDays.indexOf(d) + 1}`).join(", ");
  }, [selectedDaysSorted, selectedIsContiguous, allDays]);
  const isSingleDaySelected = selectedDays.size === 1;
  const singleSelectedDay = isSingleDaySelected ? selectedDaysSorted[0]! : null;

  function toggleDay(d: string) {
    setSelectedDays((prev) => {
      const next = new Set(prev);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  }
  function selectToday() {
    const t = today();
    setSelectedDays(allDays.includes(t) ? new Set([t]) : new Set(allDays.length > 0 ? [allDays[0]!] : []));
  }
  function selectAllDays() {
    setSelectedDays(new Set(allDays));
  }
  function selectWeekOf(d: string) {
    let start = d;
    while (utcDow(start) !== 0 && allDays.includes(addDaysStr(start, -1))) start = addDaysStr(start, -1);
    const week: string[] = [];
    let cur = start;
    while (week.length < 7 && allDays.includes(cur)) {
      week.push(cur);
      cur = addDaysStr(cur, 1);
    }
    setSelectedDays(new Set(week));
  }
  function clearDays() {
    setSelectedDays(new Set());
  }

  // רצף כרונולוגי אחד (יום→שעה) לכל הימים שנבחרו — תחנות מכל יום שחופף
  // + כל הפעילויות-עם-מיקום, בסדר-אמת. משמש גם לתצוגה וגם לחישובי-מרחק.
  const combinedActivities = useMemo(
    () => selectedDaysSorted.flatMap((d) => sortActivities(activities[d] ?? []).map((a) => ({ ...a, date: d }))),
    [selectedDaysSorted, activities],
  );
  const combinedActivitiesWithCoords = combinedActivities.filter((a) => a.lat != null && a.lon != null);
  const combinedStops = useMemo(
    () => sortedStops.filter((s) => s.lat != null && s.lon != null && selectedDaysSorted.some((d) => d >= s.startDate && d <= s.endDate)),
    [sortedStops, selectedDaysSorted],
  );

  // נקודת-הבסיס (מרכז-הפעילות) ליום/לימים הנבחרים — לצורך המלצות/מזג-אוויר.
  const referenceCenter: LatLon | null =
    combinedStops[0] && combinedStops[0].lat != null && combinedStops[0].lon != null
      ? { lat: combinedStops[0].lat, lon: combinedStops[0].lon }
      : combinedActivitiesWithCoords[0]?.lat != null
        ? { lat: combinedActivitiesWithCoords[0]!.lat!, lon: combinedActivitiesWithCoords[0]!.lon! }
        : userLocation
          ? { lat: userLocation.lat, lon: userLocation.lon }
          : stopsWithCoords[0]?.lat != null
            ? { lat: stopsWithCoords[0]!.lat!, lon: stopsWithCoords[0]!.lon! }
            : null;

  // מרכז-כובד אמיתי (ממוצע קואורדינטות אמיתיות) של כל המסלול הנוכחי — לא
  // רק הנקודה הראשונה — לשימוש כשהמשתמש מבקש "מקומות קרובים למסלול" (לא
  // רק קרובים לנקודה הראשונה).
  const routeCenterPoints: LatLon[] =
    viewMode === "trip"
      ? stopsWithCoords.map((s) => ({ lat: s.lat!, lon: s.lon! }))
      : [...combinedStops.map((s) => ({ lat: s.lat!, lon: s.lon! })), ...combinedActivitiesWithCoords.map((a) => ({ lat: a.lat!, lon: a.lon! }))];
  const routeCenterPoint: LatLon | null =
    routeCenterPoints.length > 0
      ? { lat: routeCenterPoints.reduce((s, p) => s + p.lat, 0) / routeCenterPoints.length, lon: routeCenterPoints.reduce((s, p) => s + p.lon, 0) / routeCenterPoints.length }
      : null;
  const searchCenter: LatLon | null = useRouteCenterForSearch && routeCenterPoint ? routeCenterPoint : referenceCenter;

  // --- נקודות-התחלה/סיום (יום-בודד בלבד — ר' route-planning.ts) ---
  const dayPrefs = singleSelectedDay ? loadDayRoutePrefs(scopedTripId, singleSelectedDay) : null;
  void dayPrefsVersion; // תלות מכוונת: מכריחה re-render אחרי שינוי-prefs (loadDayRoutePrefs לא state בעצמו)

  interface RoutePoint {
    id: string;
    lat: number;
    lon: number;
    label: string;
    kind: "stop" | "activity";
  }
  const dayRoutePoints: RoutePoint[] = singleSelectedDay
    ? [
        ...combinedStops.filter((s) => singleSelectedDay >= s.startDate && singleSelectedDay <= s.endDate).map((s) => ({ id: `stop-${s.id}`, lat: s.lat!, lon: s.lon!, label: s.city, kind: "stop" as const })),
        ...combinedActivitiesWithCoords.map((a) => ({ id: a.id, lat: a.lat!, lon: a.lon!, label: a.title, kind: "activity" as const })),
      ]
    : [];
  const resolvedStartPoint: RoutePoint | null =
    (dayPrefs?.startPointId ? dayRoutePoints.find((p) => p.id === dayPrefs.startPointId) : null) ?? dayRoutePoints[0] ?? null;
  const resolvedEndPoint: RoutePoint | null =
    (dayPrefs?.endPointId ? dayRoutePoints.find((p) => p.id === dayPrefs.endPointId) : null) ?? dayRoutePoints[dayRoutePoints.length - 1] ?? null;

  // אזהרה אמיתית (לא ניחוש): נקודת-הסיום רחוקה משמעותית מהמרחק-הממוצע בין
  // שאר הנקודות של אותו יום — ייתכן שאינה מתאימה למסלול.
  // בלי useMemo: התלויות (dayRoutePoints וכו') נבנות מחדש בכל רינדור, כך
  // שה-memo ממילא לא חסך דבר — חישוב זול וישיר.
  const endpointWarning = (() => {
    if (!singleSelectedDay || dayRoutePoints.length < 3 || !resolvedEndPoint) return null;
    const others = dayRoutePoints.filter((p) => p.id !== resolvedEndPoint.id);
    const avgGap = totalRouteKm(others) / Math.max(1, others.length - 1);
    const last = others[others.length - 1];
    if (!last) return null;
    const gapToEnd = haversineKm(last, resolvedEndPoint);
    if (avgGap > 0 && gapToEnd > avgGap * 3 && gapToEnd > 20) {
      return `נקודת הסיום (${resolvedEndPoint.label}) רחוקה משמעותית — מרחק אווירי משוער של כ-${formatKm(gapToEnd)} משאר המסלול של היום (לא מרחק נסיעה בפועל) — ייתכן שכדאי לבדוק את הבחירה.`;
    }
    return null;
  })();

  // --- מפה: נקודות לפי מצב-תצוגה ---
  const tripPoints: MapPoint3D[] = stopsWithCoords.map((s, i) => ({
    id: s.id,
    lat: s.lat!,
    lon: s.lon!,
    label: s.city,
    sublabel: fmtRange(s.startDate, s.endDate),
    color: DAY_COLORS[i % DAY_COLORS.length]!,
    isSelected: selectedId === s.id,
    order: i + 1,
  }));

  const daysPoints: MapPoint3D[] = [
    ...combinedStops.map((s) => {
      const pid = `stop-${s.id}`;
      const isStart = isSingleDaySelected && resolvedStartPoint?.id === pid;
      const isEnd = isSingleDaySelected && resolvedEndPoint?.id === pid;
      return {
        id: pid,
        lat: s.lat!,
        lon: s.lon!,
        label: isStart ? "🟢 התחלה" : isEnd ? "🔴 סיום" : s.city,
        sublabel: isStart || isEnd ? `${s.city} · בסיס` : `בסיס · ${fmtRange(s.startDate, s.endDate)}`,
        // צבע-מלא וברור (לא COLOR.cardBorder העמום) — הצבע הזה משמש גם
        // לצביעת קטע-המסלול היוצא מהתחנה, ולא רק לסמן עצמו; צבע שקוף-כמעט
        // הפך את קו-המסלול לבלתי-נראה בפועל (באג אמיתי שתוקן).
        color: isStart ? START_COLOR : isEnd ? END_COLOR : COLOR.purple,
        isSelected: selectedId === pid || (highlightedDay != null && selectedDaysSorted.some((d) => highlightedDay === d && d >= s.startDate && d <= s.endDate)),
        // לא alwaysExpanded: תווית-קבע-פתוחה (רחבה, עד 180px) ליד קצה המפה
        // נחתכת על-ידי overflow:hidden של מיכל-המפה — באג אמיתי שדווח.
        // הזהות (ירוק/אדום) עדיין ברורה מהצבע-לבד; הכיתוב המלא נפתח בלחיצה
        // (isSelected), בדיוק כמו כל שאר הסמנים.
        alwaysExpanded: false,
      };
    }),
    ...combinedActivitiesWithCoords.map((a, i) => {
      const isStart = isSingleDaySelected && resolvedStartPoint?.id === a.id;
      const isEnd = isSingleDaySelected && resolvedEndPoint?.id === a.id;
      return {
        id: a.id,
        lat: a.lat!,
        lon: a.lon!,
        label: isStart ? "🟢 התחלה" : isEnd ? "🔴 סיום" : a.title,
        sublabel: isStart || isEnd ? `${a.title} · ${a.time}` : selectedDays.size > 1 ? `${fmtShortDate(a.date)} · ${a.time}` : a.time,
        color: isStart ? START_COLOR : isEnd ? END_COLOR : dayColor(a.date),
        isSelected: selectedId === a.id || highlightedDay === a.date,
        order: i + 1,
        // ר' הערה מקבילה למעלה (תחנות): לא alwaysExpanded, כדי שהתווית
        // הרחבה לא תיחתך בקצה המפה — הצבע (ירוק/אדום) + המספר-הסידורי כבר
        // מזהים "התחלה/סיום" גם קומפקטי; הכיתוב המלא נפתח בלחיצה.
        alwaysExpanded: false,
      };
    }),
  ];

  const recCategories = new Set([...activeCategories].filter((c): c is NearbyPlace["category"] => c in POI_CATEGORY_LABEL));
  const utilCategories = new Set([...activeCategories].filter((c): c is UtilityPlaceCategory => c in UTILITY_CATEGORY_LABEL));

  useEffect(() => {
    if ((viewMode !== "recommendations" && !mapFilterActive) || !searchCenter) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale results synchronously before the async fetch below
      setRecommendedPlaces([]);
      setUtilityPlaces([]);
      return;
    }
    let cancelled = false;
    setLoadingRecommendations(true);
    // "הגדל אזור חיפוש" אמיתי: כשמופעל, דוגמים גם בכמה נקודות אמיתיות
    // סביב המרכז (לא רק המרכז עצמו) ומאחדים תוצאות ללא כפילויות — לא
    // ממציאים רדיוס גדול יותר, פשוט שואלים על שטח גדול יותר בפועל.
    // nearbyPlacesAction (משותף) לא מקבל פרמטר-רדיוס, אז זו הדרך האמיתית
    // היחידה להרחיב את שטח-החיפוש בלי לגעת בקובץ המשותף.
    const centers: LatLon[] = widenSearch
      ? [
          searchCenter,
          { lat: searchCenter.lat + 0.025, lon: searchCenter.lon },
          { lat: searchCenter.lat - 0.025, lon: searchCenter.lon },
          { lat: searchCenter.lat, lon: searchCenter.lon + 0.025 },
          { lat: searchCenter.lat, lon: searchCenter.lon - 0.025 },
        ]
      : [searchCenter];
    Promise.all([
      Promise.all(centers.map((c) => nearbyPlacesAction(c.lat, c.lon))),
      utilCategories.size > 0
        ? Promise.all(centers.map((c) => nearbyUtilityPlacesAction(c.lat, c.lon, [...utilCategories], widenSearch ? 2 : 1)))
        : Promise.resolve([]),
    ]).then(([placesLists, utilLists]) => {
      if (cancelled) return;
      const dedupePlaces = new Map<string, NearbyPlace>();
      for (const list of placesLists) for (const p of list) dedupePlaces.set(p.id, p);
      const dedupeUtil = new Map<string, UtilityPlace>();
      for (const list of utilLists) for (const p of list) dedupeUtil.set(p.id, p);
      setRecommendedPlaces([...dedupePlaces.values()]);
      setUtilityPlaces([...dedupeUtil.values()]);
      setLoadingRecommendations(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, mapFilterActive, searchCenter?.lat, searchCenter?.lon, [...utilCategories].join(","), widenSearch, searchRetryTick]);

  const visibleRecommendedPlaces = recommendedPlaces.filter((p) => recCategories.has(p.category));
  const visibleUtilityPlaces = utilityPlaces.filter((p) => utilCategories.has(p.category) && (!openNowOnly || isOpenNowFromTag(p.openingHours, new Date()) === "open"));

  const recommendationPoints: MapPoint3D[] =
    viewMode === "recommendations" || mapFilterActive
      ? [
          ...visibleRecommendedPlaces.map((p) => ({
            id: `poi-${p.id}`,
            lat: p.lat,
            lon: p.lon,
            label: p.name,
            sublabel: POI_CATEGORY_LABEL[p.category],
            color: POI_CATEGORY_COLOR[p.category],
            isSelected: selectedId === `poi-${p.id}`,
            excludeFromRoute: true,
          })),
          ...visibleUtilityPlaces.map((p) => ({
            id: `util-${p.id}`,
            lat: p.lat,
            lon: p.lon,
            label: p.name,
            sublabel: UTILITY_CATEGORY_LABEL[p.category],
            color: UTILITY_CATEGORY_COLOR[p.category],
            isSelected: selectedId === `util-${p.id}`,
            excludeFromRoute: true,
          })),
        ]
      : [];

  const customMarkerPoints: MapPoint3D[] = customMarkers.map((m) => ({
    id: `custom-${m.id}`,
    lat: m.lat,
    lon: m.lon,
    label: m.label,
    sublabel: m.category,
    color: categoryColor(m.category, {}),
    isSelected: selectedId === `custom-${m.id}`,
    excludeFromRoute: true,
  }));

  const basePoints = viewMode === "trip" ? tripPoints : viewMode === "days" ? daysPoints : [];
  const pickedPoint: MapPoint3D[] = pickedLocation
    ? [{ id: "picked", lat: pickedLocation.lat, lon: pickedLocation.lon, label: pickedLocation.city, sublabel: "מיקום נבחר", color: PICKED_COLOR, excludeFromRoute: true }]
    : [];
  const points = [...basePoints, ...recommendationPoints, ...customMarkerPoints, ...pickedPoint];
  const routeColor = viewMode === "trip" ? DAY_COLORS[0]! : ACTIVITY_COLOR;
  const initialCenter = userLocation ? { lat: userLocation.lat, lon: userLocation.lon, zoom: 11 } : undefined;

  // --- סיכום אמיתי (מרחק-קו-ישר, לא ניתוב; זמן-משוער, לא תנועה אמיתית) ---
  // נקודות מסודרות-כרונולוגית של יום בודד (בסיס/ים ואז פעילויות) — לחישוב
  // מרחק אמיתי *בתוך* היום בלבד, כדי לא "לחבר" אוטומטית סוף-יום להתחלת-
  // היום הבא כשלא תוכנן בפועל מעבר ביניהם.
  function pointsForDay(d: string): LatLon[] {
    return [
      ...combinedStops.filter((s) => d >= s.startDate && d <= s.endDate).map((s) => ({ lat: s.lat!, lon: s.lon! })),
      ...combinedActivitiesWithCoords.filter((a) => a.date === d).map((a) => ({ lat: a.lat!, lon: a.lon! })),
    ];
  }
  const withinDaysKm =
    viewMode === "trip" ? totalRouteKm(stopsWithCoords.map((s) => ({ lat: s.lat!, lon: s.lon! }))) : selectedDaysSorted.reduce((sum, d) => sum + totalRouteKm(pointsForDay(d)), 0);
  // מעבר בין ימים: רק כשהם עוקבים בלוח-השנה (לא בין ימים לא-רצופים
  // שנבחרו יחד בכוונה) — ורק אם יש נקודות אמיתיות בשני הימים.
  let transferKm = 0;
  if (viewMode !== "trip") {
    for (let i = 1; i < selectedDaysSorted.length; i++) {
      const prevDay = selectedDaysSorted[i - 1]!;
      const curDay = selectedDaysSorted[i]!;
      if (addDaysStr(prevDay, 1) !== curDay) continue;
      const prevPts = pointsForDay(prevDay);
      const curPts = pointsForDay(curDay);
      if (prevPts.length > 0 && curPts.length > 0) transferKm += haversineKm(prevPts[prevPts.length - 1]!, curPts[0]!);
    }
  }
  const summaryKm = withinDaysKm + transferKm;
  const summaryMinutes = estimatedMinutesForKm(summaryKm);
  const summaryStopCount = viewMode === "trip" ? stopsWithCoords.length : combinedStops.length + combinedActivitiesWithCoords.length;
  const showDistanceBreakdown = viewMode !== "trip" && selectedDaysSorted.length > 1 && transferKm > 0;

  // --- מזג-אוויר אמיתי (Open-Meteo, ר' fetchWeather המשותף) ליום בודד בלבד ---
  useEffect(() => {
    if (!isSingleDaySelected || !referenceCenter) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale weather synchronously before the async fetch below
      setWeather({ status: "idle", data: null });
      return;
    }
    let cancelled = false;
    setWeather({ status: "loading", data: null });
    fetchWeather({ lat: referenceCenter.lat, lng: referenceCenter.lon }).then((res) => {
      if (cancelled) return;
      setWeather({ status: res ? "success" : "error", data: res });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSingleDaySelected, referenceCenter?.lat, referenceCenter?.lon]);

  function handleSelectPoint(id: string | null) {
    if (id?.startsWith("poi-")) {
      const place = recommendedPlaces.find((p) => `poi-${p.id}` === id);
      if (place) {
        poiAddLock.release();
        setPendingPoiAdd(place);
        return;
      }
    }
    if (id?.startsWith("util-")) {
      const place = utilityPlaces.find((p) => `util-${p.id}` === id);
      if (place) {
        setPendingUtilityView(place);
        return;
      }
    }
    if (id?.startsWith("custom-")) {
      const marker = customMarkers.find((m) => `custom-${m.id}` === id);
      if (marker) {
        setSelectedCustomMarker(marker);
        return;
      }
    }
    setSelectedId(id);
  }

  function handleDeleteCustomMarker() {
    if (!selectedCustomMarker) return;
    if (!confirm(`למחוק את הסימון "${selectedCustomMarker.label}"?`)) return;
    deleteCustomMarker(scopedTripId, selectedCustomMarker.id);
    setSelectedCustomMarker(null);
    reload();
  }

  function handleAddPoiAsActivity() {
    if (!pendingPoiAdd || !singleSelectedDay || !poiAddLock.lock()) return;
    const place = pendingPoiAdd;
    saveActivity(scopedTripId, singleSelectedDay, {
      id: nextId("act"),
      time: nowTime(),
      durationLabel: "שעה",
      title: place.name,
      category: POI_ACTIVITY_CATEGORY[place.category],
      location: POI_CATEGORY_LABEL[place.category],
      notes: "",
      lat: place.lat,
      lon: place.lon,
    });
    setPendingPoiAdd(null);
    reload();
  }

  async function handleMapClick(lat: number, lon: number) {
    setSelectedId(null);
    setPendingPoiAdd(null);
    setPendingUtilityView(null);
    setSelectedCustomMarker(null);
    setPickingLoading(true);
    const place = await reverseGeocodePlaceAction(lat, lon);
    setPickingLoading(false);
    if (!place) return;
    setPickedLocation({ lat, lon, city: place.city, countryCode: place.countryCode, displayName: place.displayName });
  }

  function handleSaveCustomMarker() {
    if (!pickedLocation || !customMarkerCategory.trim()) return;
    addCustomMarker(scopedTripId, {
      lat: pickedLocation.lat,
      lon: pickedLocation.lon,
      label: customMarkerLabel.trim() || pickedLocation.displayName,
      category: customMarkerCategory.trim(),
    });
    setAddingCustomMarker(false);
    setCustomMarkerLabel("");
    setCustomMarkerCategory("");
    setPickedLocation(null);
    reload();
  }

  function handleSaveStop(patch: Omit<TripStop, "id">) {
    if (editingStop?.mode === "edit" && editingStop.stop) updateStop(scopedTripId, editingStop.stop.id, patch);
    else addStop(scopedTripId, patch);
    reload();
    setEditingStop(null);
    setPickedLocation(null);
  }
  function handleDeleteStop() {
    if (editingStop?.mode !== "edit" || !editingStop.stop) return;
    if (!confirm(`למחוק את התחנה "${editingStop.stop.city}"?`)) return;
    deleteStop(scopedTripId, editingStop.stop.id);
    reload();
    setEditingStop(null);
  }

  function handleOptimizeOrder() {
    if (!singleSelectedDay) return;
    const dayActs = sortActivities(activities[singleSelectedDay] ?? []);
    const orderedIds = optimizeActivityOrder(dayActs, resolvedEndPoint?.kind === "activity" ? resolvedEndPoint.id : undefined);
    reorderActivitiesForDate(scopedTripId, singleSelectedDay, orderedIds);
    reload();
  }

  function handleMoveActivity(dayKey: string, id: string, direction: -1 | 1) {
    const dayActs = sortActivities(activities[dayKey] ?? []);
    const ids = dayActs.map((a) => a.id);
    const idx = ids.indexOf(id);
    const swapWith = idx + direction;
    if (idx === -1 || swapWith < 0 || swapWith >= ids.length) return;
    [ids[idx], ids[swapWith]] = [ids[swapWith]!, ids[idx]!];
    reorderActivitiesForDate(scopedTripId, dayKey, ids);
    reload();
  }

  function handleMoveActivityToDay(activityId: string, fromDay: string, toDay: string) {
    if (!toDay || toDay === fromDay) return;
    const found = findActivity(scopedTripId, activityId);
    if (!found) return;
    deleteActivity(scopedTripId, activityId);
    saveActivity(scopedTripId, toDay, found.activity);
    reload();
  }

  function handleSetEndpoint(kind: "start" | "end", pointId: string) {
    if (!singleSelectedDay) return;
    saveDayRoutePrefs(scopedTripId, singleSelectedDay, kind === "start" ? { startPointId: pointId } : { endPointId: pointId });
    setDayPrefsVersion((v) => v + 1);
    setEditingEndpointFor(null);
    setEndpointSearch("");
  }
  async function handleSetEndpointFromAddress() {
    if (!singleSelectedDay || !endpointSearch.trim() || !editingEndpointFor) return;
    setEndpointSearchLoading(true);
    const geo = await geocodeQueryAction(endpointSearch.trim());
    setEndpointSearchLoading(false);
    if (!geo) return;
    const customId = `custom-endpoint:${endpointSearch.trim()}:${geo.lat}:${geo.lon}`;
    saveDayRoutePrefs(scopedTripId, singleSelectedDay, editingEndpointFor === "start" ? { startPointId: customId } : { endPointId: customId });
    setDayPrefsVersion((v) => v + 1);
    setEditingEndpointFor(null);
    setEndpointSearch("");
  }

  function handleTogglePriority(pointId: string, current: PointPriority | undefined) {
    if (!singleSelectedDay) return;
    const order: (PointPriority | null)[] = [null, "must", "flexible", "skip"];
    const next = order[(order.indexOf(current ?? null) + 1) % order.length]!;
    setPointPriority(scopedTripId, singleSelectedDay, pointId, next);
    setDayPrefsVersion((v) => v + 1);
  }

  function handleSaveVersion() {
    if (!singleSelectedDay || !versionLabel.trim()) return;
    const ids = sortActivities(activities[singleSelectedDay] ?? []).map((a) => a.id);
    saveRouteVersion(scopedTripId, singleSelectedDay, versionLabel.trim(), ids);
    setSavingVersion(false);
    setVersionLabel("");
    setDayPrefsVersion((v) => v + 1);
  }
  function handleRestoreVersion(orderedIds: string[]) {
    if (!singleSelectedDay) return;
    reorderActivitiesForDate(scopedTripId, singleSelectedDay, orderedIds);
    reload();
  }

  function toggleCategory(cat: NearbyPlace["category"] | UtilityPlaceCategory) {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }

  if (!checked) return null;

  const versions = singleSelectedDay ? loadRouteVersions(scopedTripId, singleSelectedDay) : [];

  return (
    <div style={{ width: "100%", height: "100dvh", maxHeight: "100dvh", background: COLOR.pageBg, color: COLOR.textPrimary, fontFamily: "var(--font-assistant), sans-serif", direction: "rtl", display: "flex", flexDirection: "column", overflow: "hidden", paddingBottom: `${NAV_HEIGHT}px` }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 16px 4px", flexShrink: 0 }}>
        <button type="button" onClick={() => goBack()} aria-label="חזרה" style={{ width: "32px", height: "32px", borderRadius: "50%", background: COLOR.cardBg, border: `1px solid ${COLOR.cardBorder}`, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, fontSize: "16px" }}>
          ‹
        </button>
        <h1 style={{ margin: 0, fontSize: "16px", fontWeight: 800, color: "#fff", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "center" }}>המפה שלי</h1>
        <button
          type="button"
          onClick={() => setEditingStop({ mode: "add", stop: null })}
          aria-label="הוספת יעד"
          style={{ width: "32px", height: "32px", borderRadius: "50%", background: COLOR.cardBg, border: `1px solid ${COLOR.cardBorder}`, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, fontSize: "16px" }}
        >
          +
        </button>
        <TripSwitcherPill />
      </div>

      {!tripId ? (
        <div style={{ margin: "0 16px 6px", fontSize: "11px", color: COLOR.textSecondary, background: "rgba(255,255,255,0.04)", border: `1px solid ${COLOR.cardBorder}`, borderRadius: "10px", padding: "7px 10px" }}>
          אין כרגע טיול פעיל — אפשר עדיין לחקור את המפה ולבחור מקומות; כדי לתכנן ימים מלאים{" "}
          <button type="button" onClick={() => router.push("/trips")} style={{ background: "none", border: "none", color: COLOR.purpleText, fontWeight: 700, cursor: "pointer", padding: 0, fontSize: "11px", textDecoration: "underline" }}>
            בחרו או צרו טיול
          </button>
          .
        </div>
      ) : null}

      {/* 3 כפתורי-מצב-תצוגה ברורים, לפי המפרט: כל הטיול / הימים שלי / המלצות */}
      <div style={{ display: "flex", gap: "6px", padding: "0 16px 8px", flexShrink: 0 }}>
        {(
          [
            { key: "trip" as const, label: "כל הטיול" },
            { key: "days" as const, label: "הימים שלי" },
            { key: "recommendations" as const, label: "המלצות" },
          ]
        ).map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setViewMode(m.key)}
            style={{ flex: 1, padding: "10px 6px", borderRadius: "12px", fontSize: "12.5px", fontWeight: 800, cursor: "pointer", background: viewMode === m.key ? COLOR.purple : "#12213f", border: `1px solid ${viewMode === m.key ? COLOR.purple : COLOR.cardBorder}`, color: "#fff" }}
          >
            {m.label}
          </button>
        ))}
      </div>

      {viewMode === "days" && stops.length > 0 ? (
        <div style={{ flexShrink: 0 }}>
          <div style={{ display: "flex", gap: "6px", padding: "0 16px 6px", flexShrink: 0 }}>
            <button type="button" onClick={selectToday} style={quickBtnStyle(false)}>
              היום
            </button>
            <button type="button" onClick={selectAllDays} style={quickBtnStyle(selectedDays.size === allDays.length && allDays.length > 0)}>
              כל הטיול
            </button>
            {allDays.length > 7 ? (
              <button type="button" onClick={() => selectWeekOf(singleSelectedDay ?? allDays[0]!)} style={quickBtnStyle(false)}>
                בחר שבוע
              </button>
            ) : null}
            <button type="button" onClick={clearDays} disabled={selectedDays.size === 0} style={{ ...quickBtnStyle(false), opacity: selectedDays.size === 0 ? 0.4 : 1 }}>
              נקה
            </button>
          </div>
          <div style={{ display: "flex", gap: "6px", overflowX: "auto", padding: "0 16px 6px", flexShrink: 0 }}>
            {allDays.map((d) => {
              const active = selectedDays.has(d);
              const dd = new Date(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(d)}
                  style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: "2px", padding: "6px 10px", borderRadius: "12px", background: active ? dayColor(d) : "#12213f", border: `1px solid ${active ? dayColor(d) : COLOR.cardBorder}`, cursor: "pointer", position: "relative" }}
                >
                  {active ? <span aria-hidden style={{ position: "absolute", top: "2px", insetInlineEnd: "2px", fontSize: "8px", color: "#fff" }}>✓</span> : null}
                  <span style={{ fontSize: "9.5px", color: active ? "#fff" : COLOR.textSecondary }}>{fmtWeekday(d)}</span>
                  <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#fff" }}>{dd.getDate()}</span>
                </button>
              );
            })}
          </div>
          {selectedDaysSorted.length > 1 ? <div style={{ padding: "0 16px 4px", fontSize: "11px", color: COLOR.textSecondary }}>{selectedDaysLabel}</div> : null}
          {selectedDaysSorted.length > 1 ? (
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", padding: "0 16px 6px" }}>
              {selectedDaysSorted.map((d) => (
                <button key={d} type="button" onClick={() => setHighlightedDay((h) => (h === d ? null : d))} style={{ display: "flex", alignItems: "center", gap: "5px", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  <span aria-hidden style={{ width: "9px", height: "9px", borderRadius: "50%", background: dayColor(d), boxShadow: highlightedDay === d ? `0 0 0 2px #fff` : "none" }} />
                  <span style={{ fontSize: "9.5px", color: COLOR.textMuted }}>{fmtShortDate(d)}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {viewMode === "recommendations" ? (
        <div style={{ display: "flex", gap: "6px", overflowX: "auto", padding: "0 16px 8px", flexShrink: 0 }}>
          {(Object.keys(POI_CATEGORY_LABEL) as (keyof typeof POI_CATEGORY_LABEL)[]).map((cat) => (
            <button key={cat} type="button" aria-pressed={activeCategories.has(cat)} onClick={() => toggleCategory(cat)} style={filterChipStyle(activeCategories.has(cat), POI_CATEGORY_COLOR[cat])}>
              <span aria-hidden style={{ marginInlineEnd: "4px" }}>{POI_CATEGORY_ICON[cat]}</span>{POI_CATEGORY_LABEL[cat]}
            </button>
          ))}
          {(Object.keys(UTILITY_CATEGORY_LABEL) as UtilityPlaceCategory[]).map((cat) => (
            <button key={cat} type="button" aria-pressed={activeCategories.has(cat)} onClick={() => toggleCategory(cat)} style={filterChipStyle(activeCategories.has(cat), UTILITY_CATEGORY_COLOR[cat])}>
              <span aria-hidden style={{ marginInlineEnd: "4px" }}>{UTILITY_CATEGORY_ICON[cat]}</span>{UTILITY_CATEGORY_LABEL[cat]}
            </button>
          ))}
          <button type="button" onClick={() => setOpenNowOnly((v) => !v)} style={filterChipStyle(openNowOnly, COLOR.turquoise)}>
            פתוח עכשיו*
          </button>
        </div>
      ) : null}

      {/* מפה — אותו מנוע/יכולות בדיוק (MapLibre GL, לא Leaflet), רק גובה
          בינוני יותר וטור-כפתורים בצד, לפי המפרט. */}
      <div style={{ display: "flex", gap: "8px", padding: "0 16px", flexShrink: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setPitch((p) => (p > 20 ? 0 : 55))}
            aria-label={pitch > 20 ? "מעבר לתצוגה דו-ממדית" : "מעבר לתצוגה תלת-ממדית"}
            style={{ width: "38px", height: "38px", borderRadius: "50%", background: pitch > 20 ? COLOR.purple : COLOR.cardBg, border: `1px solid ${pitch > 20 ? COLOR.purple : COLOR.cardBorder}`, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "10px", fontWeight: 800 }}
          >
            {pitch > 20 ? "3D" : "2D"}
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterPanelOpen((v) => !v);
              setMapFilterActive(true);
            }}
            aria-label="סינון מקומות על המפה"
            aria-pressed={filterPanelOpen}
            style={{ width: "38px", height: "38px", borderRadius: "50%", background: filterPanelOpen ? COLOR.purple : COLOR.cardBg, border: `1px solid ${filterPanelOpen ? COLOR.purple : COLOR.cardBorder}`, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "15px" }}
          >
            ⚲
          </button>
          <button
            type="button"
            onClick={() => (userLocation ? setFitSignal((v) => v + 1) : requestUserLocation(true))}
            aria-label="המיקום שלי"
            title={userLocation ? undefined : "הצגת המיקום שלי במפה (הדפדפן יבקש הרשאה)"}
            style={{ width: "38px", height: "38px", borderRadius: "50%", background: COLOR.cardBg, border: `1px solid ${COLOR.cardBorder}`, color: userLocation ? "#fff" : COLOR.textMuted, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "15px" }}
          >
            ◎
          </button>
        </div>
        <div style={{ position: "relative", flex: 1, minWidth: 0, height: "175px", borderRadius: "18px", overflow: "hidden", border: `1px solid ${COLOR.purple}40`, boxShadow: `0 0 0 1px rgba(138,90,223,0.12), 0 0 24px rgba(138,90,223,0.18), 0 10px 24px rgba(0,0,0,0.35)` }}>
          <MapLibreMap points={points} routeColor={routeColor} pitch={pitch} onSelect={handleSelectPoint} onMapClick={handleMapClick} fitSignal={fitSignal} initialCenter={initialCenter} />
          {backfilling ? <MapBadge text="מאתר מיקומים אמיתיים לתחנות..." /> : null}
          {pickingLoading ? <MapBadge text="מזהה את המקום שנבחר..." /> : null}
        </div>
      </div>

      {filterPanelOpen && viewMode !== "recommendations" ? (
        <div style={{ display: "flex", gap: "6px", overflowX: "auto", padding: "8px 16px 0", flexShrink: 0 }}>
          {(Object.keys(POI_CATEGORY_LABEL) as (keyof typeof POI_CATEGORY_LABEL)[]).map((cat) => (
            <button key={cat} type="button" aria-pressed={activeCategories.has(cat)} onClick={() => toggleCategory(cat)} style={filterChipStyle(activeCategories.has(cat), POI_CATEGORY_COLOR[cat])}>
              <span aria-hidden style={{ marginInlineEnd: "4px" }}>{POI_CATEGORY_ICON[cat]}</span>{POI_CATEGORY_LABEL[cat]}
            </button>
          ))}
          {(Object.keys(UTILITY_CATEGORY_LABEL) as UtilityPlaceCategory[]).map((cat) => (
            <button key={cat} type="button" aria-pressed={activeCategories.has(cat)} onClick={() => toggleCategory(cat)} style={filterChipStyle(activeCategories.has(cat), UTILITY_CATEGORY_COLOR[cat])}>
              <span aria-hidden style={{ marginInlineEnd: "4px" }}>{UTILITY_CATEGORY_ICON[cat]}</span>{UTILITY_CATEGORY_LABEL[cat]}
            </button>
          ))}
        </div>
      ) : null}

      {viewMode === "recommendations" ? (
        <div style={{ padding: "4px 16px 0", fontSize: "10.5px", color: COLOR.textSecondary, flexShrink: 0 }}>* &quot;פתוח עכשיו&quot; מבוסס תג opening_hours אמיתי מ-OpenStreetMap, כשקיים בפורמט פשוט. מקומות בלי תג כזה לא מסוננים (לא ידוע, לא &quot;סגור&quot;).</div>
      ) : null}

      {endpointWarning ? (
        <div style={{ margin: "8px 16px 0", padding: "8px 10px", borderRadius: "10px", background: "rgba(245,165,68,0.12)", border: `1px solid ${COLOR.warning}40`, color: COLOR.warning, fontSize: "10.5px", flexShrink: 0 }}>⚠ {endpointWarning}</div>
      ) : null}

      {pendingPoiAdd ? (
        <SidePanel color={POI_CATEGORY_COLOR[pendingPoiAdd.category]} title={`${POI_CATEGORY_LABEL[pendingPoiAdd.category]} · המלצה בקרבת מקום`} name={pendingPoiAdd.name} onClose={() => setPendingPoiAdd(null)}>
          {isSingleDaySelected ? (
            <button type="button" onClick={handleAddPoiAsActivity} style={panelActionBtnStyle(POI_CATEGORY_COLOR[pendingPoiAdd.category])}>
              + הוספה כפעילות
            </button>
          ) : (
            <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>בחרו יום בודד ב&quot;הימים שלי&quot; כדי להוסיף כפעילות</div>
          )}
        </SidePanel>
      ) : null}

      {pendingUtilityView ? (
        <SidePanel color={UTILITY_CATEGORY_COLOR[pendingUtilityView.category]} title={UTILITY_CATEGORY_LABEL[pendingUtilityView.category]} name={pendingUtilityView.name} onClose={() => setPendingUtilityView(null)}>
          <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>
            שעות פתיחה: {pendingUtilityView.openingHours ?? "לא ידוע"}
            {pendingUtilityView.phone ? ` · טלפון: ${pendingUtilityView.phone}` : ""}
          </div>
        </SidePanel>
      ) : null}

      {pickedLocation ? (
        <div style={{ margin: "10px 16px 0", padding: "12px", borderRadius: "14px", background: "#12213f", border: `1px solid ${COLOR.purple}55`, display: "flex", flexDirection: "column", gap: "10px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>מיקום נבחר</div>
              <div style={{ fontSize: "13px", fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pickedLocation.displayName}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPickedLocation(null);
                setAddingCustomMarker(false);
                setCustomMarkerLabel("");
                setCustomMarkerCategory("");
              }}
              aria-label="ביטול הבחירה"
              style={{ width: "28px", height: "28px", borderRadius: "50%", background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", cursor: "pointer", flexShrink: 0 }}
            >
              ✕
            </button>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" onClick={() => setEditingStop({ mode: "add", stop: null })} style={{ flex: 1, padding: "9px", borderRadius: "10px", background: COLOR.purple, border: "none", color: "#fff", fontSize: "11.5px", fontWeight: 800, cursor: "pointer" }}>
              + הוספה כתחנה
            </button>
            <button
              type="button"
              onClick={() => setAddingCustomMarker((v) => !v)}
              style={{ flex: 1, padding: "9px", borderRadius: "10px", background: addingCustomMarker ? COLOR.turquoise : "rgba(255,255,255,0.06)", border: `1px solid ${addingCustomMarker ? COLOR.turquoise : COLOR.cardBorder}`, color: addingCustomMarker ? "#04241c" : "#fff", fontSize: "11.5px", fontWeight: 800, cursor: "pointer" }}
            >
              + סימון מותאם אישית
            </button>
          </div>
          {addingCustomMarker ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <input value={customMarkerLabel} onChange={(e) => setCustomMarkerLabel(e.target.value)} placeholder={pickedLocation.displayName} style={inputStyle} />
              <input value={customMarkerCategory} onChange={(e) => setCustomMarkerCategory(e.target.value)} placeholder="קטגוריה (למשל: פארק ילדים)" style={inputStyle} />
              {markerCategories.length > 0 ? (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {markerCategories.map((c) => (
                    <button key={c} type="button" onClick={() => setCustomMarkerCategory(c)} style={{ padding: "4px 9px", borderRadius: "999px", background: `${categoryColor(c, {})}22`, border: `1px solid ${categoryColor(c, {})}55`, color: categoryColor(c, {}), fontSize: "10px", fontWeight: 700, cursor: "pointer" }}>
                      {c}
                    </button>
                  ))}
                </div>
              ) : null}
              <button type="button" onClick={handleSaveCustomMarker} disabled={!customMarkerCategory.trim()} style={panelActionBtnStyle(COLOR.turquoise, !customMarkerCategory.trim())}>
                שמירת הסימון
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {selectedCustomMarker ? (
        <SidePanel color={categoryColor(selectedCustomMarker.category, {})} title={`${selectedCustomMarker.category} · סימון מותאם אישית`} name={selectedCustomMarker.label} onClose={() => setSelectedCustomMarker(null)}>
          <button type="button" onClick={handleDeleteCustomMarker} style={{ padding: "8px 14px", borderRadius: "10px", background: "none", border: `1px solid ${COLOR.danger}55`, color: COLOR.danger, fontSize: "11.5px", fontWeight: 800, cursor: "pointer" }}>
            מחיקה
          </button>
        </SidePanel>
      ) : null}

      {/* כרטיס-סיכום אמיתי — מרחק-קו-ישר בפועל (Haversine), לא מרחק-נסיעה;
          זמן משוער ממהירות-ממוצעת קבועה, לא נתון-תנועה אמיתי. שני התיוגים
          מוצגים תמיד ליד המספרים, לא רק בהערת-שוליים, לפי הדרישה. */}
      {stops.length > 0 ? (
        <div style={{ margin: "6px 16px 0", padding: "8px 10px", borderRadius: "14px", background: "#12213f", border: `1px solid ${COLOR.cardBorder}`, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px", flexShrink: 0 }}>
          <SummaryStat label="נקודות" value={String(summaryStopCount)} />
          <SummaryStat label="ימים נבחרו" value={viewMode === "trip" ? String(allDays.length) : String(selectedDays.size)} />
          <SummaryStat label="מרחק אווירי משוער" value={formatKm(summaryKm)} />
          <SummaryStat label="זמן נסיעה משוער" value={formatMinutes(summaryMinutes)} />
        </div>
      ) : null}
      {showDistanceBreakdown ? (
        <div style={{ margin: "4px 16px 0", padding: "6px 10px", borderRadius: "10px", background: "rgba(255,255,255,0.04)", display: "flex", flexWrap: "wrap", gap: "4px 12px", fontSize: "11.5px", color: COLOR.textSecondary, flexShrink: 0 }}>
          <span>מרחק בתוך הימים: <b style={{ color: "#fff" }}>{formatKm(withinDaysKm)}</b></span>
          <span>מרחק מעבר בין ימים: <b style={{ color: "#fff" }}>{formatKm(transferKm)}</b></span>
          <span>סה&quot;כ: <b style={{ color: "#fff" }}>{formatKm(summaryKm)}</b></span>
        </div>
      ) : null}
      {stops.length > 0 && viewMode !== "trip" ? (
        <div style={{ padding: "3px 16px 0", fontSize: "11.5px", color: COLOR.textSecondary, flexShrink: 0 }}>מרחק/זמן משוערים בקו-ישר בין הנקודות — לא נתוני-ניתוב-כבישים/תנועה אמיתיים (אין מנוע-ניתוב מחובר). מעבר בין ימים לא-רצופים בלוח אינו נכלל.</div>
      ) : null}

      {isSingleDaySelected && weather.status !== "idle" ? (
        <div style={{ margin: "6px 16px 0", padding: "6px 12px", borderRadius: "12px", background: "#12213f", border: `1px solid ${COLOR.cardBorder}`, display: "flex", alignItems: "center", gap: "8px", flexShrink: 0, fontSize: "11px" }}>
          {weather.status === "loading" ? (
            <span style={{ color: COLOR.textSecondary }}>טוען מזג-אוויר אמיתי...</span>
          ) : weather.status === "success" && weather.data ? (
            <>
              <span style={{ fontWeight: 800, color: "#fff" }}>{fmtTemp(weather.data.temperatureC)}</span>
              <span style={{ color: COLOR.textSecondary }}>{weather.data.condition}</span>
              {weather.data.sunset ? <span style={{ color: COLOR.textMuted }}>· שקיעה {destinationTime(weather.data.sunset)}</span> : null}
              <span style={{ color: COLOR.textMuted, marginInlineStart: "auto" }}>Open-Meteo</span>
            </>
          ) : (
            <span style={{ color: COLOR.warning }}>אין חיבור למזג-האוויר כרגע</span>
          )}
        </div>
      ) : null}

      {/* כרטיס תחתון נגלל/נסגר — התוכן משתנה לפי מצב-התצוגה. */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", marginTop: "8px" }}>
        <button
          type="button"
          onClick={() => setSheetExpanded((v) => !v)}
          // אזור-לחיצה שקוף 72x32 סביב הידית הנראית (40x5) — padding + margin שלילי
          // שומרים על אותו מיקום ומראה בדיוק (marginBottom המקורי 6px = 15-9).
          style={{ alignSelf: "center", padding: "12px 16px 15px", margin: "-12px 0 -9px", background: "none", border: "none", cursor: "pointer", flexShrink: 0, display: "flex" }}
          aria-label={sheetExpanded ? "כיווץ הרשימה" : "הרחבת הרשימה"}
          aria-expanded={sheetExpanded}
        >
          <span aria-hidden style={{ display: "block", width: "40px", height: "5px", borderRadius: "999px", background: "rgba(255,255,255,0.25)" }} />
        </button>
        {sheetExpanded ? (
          <div style={{ padding: "0 16px 10px", flex: 1, minHeight: 0, overflowY: "auto" }}>
            {stops.length === 0 ? (
              <div style={{ fontSize: "12px", color: COLOR.textSecondary, textAlign: "center", padding: "6px 2px" }}>אין עדיין מסלול — לחצו על המפה כדי לבחור מקום, או על + כדי להוסיף יעד ישירות</div>
            ) : viewMode === "trip" ? (
              <>
                <TripStopsList sortedStops={sortedStops} selectedId={selectedId} onSelect={setSelectedId} onEdit={(s) => setEditingStop({ mode: "edit", stop: s })} />
                {allDays.length > 0 ? (
                  <button type="button" onClick={() => setAllDaysListOpen((v) => !v)} style={{ marginTop: "8px", width: "100%", padding: "9px", borderRadius: "10px", background: "rgba(138,90,223,0.14)", border: `1px solid ${COLOR.purple}40`, color: COLOR.purpleText, fontSize: "11.5px", fontWeight: 800, cursor: "pointer" }}>
                    {allDaysListOpen ? "✕ סגירת רשימת הימים" : "📅 הצג את כל הימים ←"}
                  </button>
                ) : null}
                {allDaysListOpen ? (
                  <div style={{ marginTop: "8px", padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.03)", border: `1px solid ${COLOR.cardBorder}` }}>
                    <DaysPlanList
                      tripId={tripId}
                      selectedDaysSorted={allDays}
                      allDays={allDays}
                      activities={activities}
                      stops={sortedStops}
                      dayColor={dayColor}
                      selectedId={selectedId}
                      onSelect={setSelectedId}
                      isSingleDaySelected={false}
                      dayPrefs={null}
                      resolvedStartPoint={null}
                      resolvedEndPoint={null}
                      onEditEndpoint={() => {}}
                      onOptimize={handleOptimizeOrder}
                      onMove={handleMoveActivity}
                      onMoveToDay={handleMoveActivityToDay}
                      onTogglePriority={handleTogglePriority}
                      onOpenFullPlan={(d) => router.push(`/trips/${tripId}/plan?day=${d}`)}
                      onFocusDay={(d) => {
                        setViewMode("days");
                        setSelectedDays(new Set([d]));
                        setAllDaysListOpen(false);
                      }}
                      versions={[]}
                      onStartSaveVersion={() => {}}
                      onRestoreVersion={() => {}}
                      onDeleteVersion={() => {}}
                    />
                  </div>
                ) : null}
                <BottomRouteActions
                  canOptimize={!!singleSelectedDay && dayRoutePoints.length >= 2}
                  onOptimize={handleOptimizeOrder}
                  onShowRecommendations={() => setViewMode("recommendations")}
                />
              </>
            ) : viewMode === "recommendations" ? (
              <RecommendationsList
                places={visibleRecommendedPlaces}
                utilities={visibleUtilityPlaces}
                referenceCenter={searchCenter}
                selectedId={selectedId}
                onSelectPoi={setPendingPoiAdd}
                onSelectUtility={setPendingUtilityView}
                loading={loadingRecommendations}
                widenSearch={widenSearch}
                onWiden={() => setWidenSearch(true)}
                onChangeCategory={() => setActiveCategories(new Set([...(Object.keys(POI_CATEGORY_LABEL) as NearbyPlace["category"][]), ...(Object.keys(UTILITY_CATEGORY_LABEL) as UtilityPlaceCategory[])]))}
                useRouteCenter={useRouteCenterForSearch}
                onUseRouteCenter={() => setUseRouteCenterForSearch(true)}
                onRetry={() => setSearchRetryTick((v) => v + 1)}
              />
            ) : selectedDays.size === 0 ? (
              <div style={{ fontSize: "12px", color: COLOR.textMuted, textAlign: "center", padding: "16px 2px" }}>בחרו יום אחד או יותר למעלה כדי לראות ולתכנן את המסלול שלהם</div>
            ) : (
              <>
                <DaysPlanList
                  tripId={tripId}
                  selectedDaysSorted={selectedDaysSorted}
                  allDays={allDays}
                  activities={activities}
                  stops={sortedStops}
                  dayColor={dayColor}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  isSingleDaySelected={isSingleDaySelected}
                  dayPrefs={dayPrefs}
                  resolvedStartPoint={resolvedStartPoint}
                  resolvedEndPoint={resolvedEndPoint}
                  onEditEndpoint={(kind) => setEditingEndpointFor(kind)}
                  onOptimize={handleOptimizeOrder}
                  onMove={handleMoveActivity}
                  onMoveToDay={handleMoveActivityToDay}
                  onTogglePriority={handleTogglePriority}
                  onOpenFullPlan={(d) => router.push(`/trips/${tripId}/plan?day=${d}`)}
                  onFocusDay={(d) => setSelectedDays(new Set([d]))}
                  versions={versions}
                  onStartSaveVersion={() => setSavingVersion(true)}
                  onRestoreVersion={handleRestoreVersion}
                  onDeleteVersion={(id) => {
                    if (singleSelectedDay) {
                      deleteRouteVersion(scopedTripId, singleSelectedDay, id);
                      setDayPrefsVersion((v) => v + 1);
                    }
                  }}
                />
                <BottomRouteActions
                  canOptimize={!!singleSelectedDay && dayRoutePoints.length >= 2}
                  onOptimize={handleOptimizeOrder}
                  onShowRecommendations={() => setViewMode("recommendations")}
                />
              </>
            )}
          </div>
        ) : null}
        {/* מרווח-בטיחות קבוע (לא באזור-הגלילה): מצמצם בפועל את גובה תיבת-
            הגלילה שמעליו (flex:1 חולק את השטח עם האח הקבוע הזה), כדי שאף
            שורה אמיתית לא תיוותר, במנוחה, מאחורי כפתור עוזר ה-AI הגלובלי
            הצף (עיגול קבוע 52px + מרווח 16px מעל סרגל-הניווט, סה"כ 68px —
            ראו ai-assistant.tsx/design-system.tsx). לא נוגע ברכיב המשותף
            עצמו, רק משאיר לו "אזור בטוח" ריק במסך המפה. */}
        <div aria-hidden style={{ height: "80px", flexShrink: 0 }} />
      </div>

      <ToastBar toast={locationToast} />
      <BottomNav active="map" />

      {editingStop ? (
        <StopEditSheet
          initial={editingStop.stop}
          prefill={pickedLocation && editingStop.mode === "add" ? { city: pickedLocation.city, countryCode: pickedLocation.countryCode, lat: pickedLocation.lat, lon: pickedLocation.lon } : undefined}
          onClose={() => setEditingStop(null)}
          onSave={handleSaveStop}
          onDelete={editingStop.mode === "edit" ? handleDeleteStop : undefined}
        />
      ) : null}

      {editingEndpointFor && singleSelectedDay ? (
        <EndpointPickerSheet
          kind={editingEndpointFor}
          points={dayRoutePoints}
          search={endpointSearch}
          searchLoading={endpointSearchLoading}
          onSearchChange={setEndpointSearch}
          onSearchSubmit={handleSetEndpointFromAddress}
          onPick={(id) => handleSetEndpoint(editingEndpointFor, id)}
          onUseCurrentLocation={userLocation ? () => handleSetEndpoint(editingEndpointFor, "current") : undefined}
          onClose={() => {
            setEditingEndpointFor(null);
            setEndpointSearch("");
          }}
        />
      ) : null}

      {savingVersion ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={() => setSavingVersion(false)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
          <div ref={saveVersionDialogRef} role="dialog" aria-modal="true" aria-label="שמירת גרסה" tabIndex={-1} style={{ position: "relative", width: "100%", maxWidth: "480px", background: "#0e1930", borderTop: `1px solid ${COLOR.cardBorder}`, borderTopLeftRadius: "20px", borderTopRightRadius: "20px", padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ fontSize: "14px", fontWeight: 800, color: "#fff" }}>שמירת המצב הנוכחי כגרסה</div>
            <input value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} placeholder="שם לגרסה, למשל: לפני שינוי הסדר" style={inputStyle} autoFocus />
            <button type="button" onClick={handleSaveVersion} disabled={!versionLabel.trim()} style={panelActionBtnStyle(COLOR.purple, !versionLabel.trim())}>
              שמירה
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function quickBtnStyle(active: boolean): React.CSSProperties {
  return { padding: "6px 12px", borderRadius: "999px", fontSize: "11px", fontWeight: 700, cursor: "pointer", background: active ? COLOR.purple : "#12213f", border: `1px solid ${active ? COLOR.purple : COLOR.cardBorder}`, color: "#fff", whiteSpace: "nowrap" };
}
function filterChipStyle(active: boolean, color: string): React.CSSProperties {
  return { flexShrink: 0, padding: "7px 12px", borderRadius: "999px", fontSize: "11px", fontWeight: 700, cursor: "pointer", background: active ? `${color}33` : "#12213f", border: `1px solid ${active ? color : COLOR.cardBorder}`, color: active ? color : COLOR.textSecondary, whiteSpace: "nowrap" };
}
const inputStyle: React.CSSProperties = { padding: "9px 10px", borderRadius: "8px", background: "#0e1930", border: `1px solid ${COLOR.cardBorder}`, color: "#fff", fontSize: "12px" };
function panelActionBtnStyle(color: string, disabled?: boolean): React.CSSProperties {
  return { padding: "9px", borderRadius: "10px", background: disabled ? "rgba(255,255,255,0.08)" : color, border: "none", color: disabled ? COLOR.textMuted : "#fff", fontSize: "12px", fontWeight: 800, cursor: disabled ? "default" : "pointer" };
}

/** שני כפתורים ברורים בתחתית רשימת-התחנות — קוראים ליכולות אמיתיות
 * שכבר קיימות (מיטוב-לפי-מרחק heuristic; מעבר לטאב "המלצות" האמיתי), לא
 * פעולות-דמה חדשות. "שפר לי את המסלול" מושבת בכנות (לא מוסתר) כשאין
 * יום-בודד עם 2+ נקודות ממוקמות לאופטימיזציה. */
function BottomRouteActions({ canOptimize, onOptimize, onShowRecommendations }: { canOptimize: boolean; onOptimize: () => void; onShowRecommendations: () => void }) {
  return (
    <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
      <button
        type="button"
        onClick={onOptimize}
        disabled={!canOptimize}
        title={canOptimize ? undefined : "בחרו יום בודד עם 2 נקודות או יותר ב'הימים שלי' כדי למטב"}
        style={{ flex: 1, padding: "11px", borderRadius: "12px", background: canOptimize ? COLOR.purple : "rgba(255,255,255,0.06)", border: `1px solid ${canOptimize ? COLOR.purple : COLOR.cardBorder}`, color: canOptimize ? "#fff" : COLOR.textMuted, fontSize: "12px", fontWeight: 800, cursor: canOptimize ? "pointer" : "default" }}
      >
        ⇄ שפר לי את המסלול
      </button>
      <button
        type="button"
        onClick={onShowRecommendations}
        style={{ flex: 1, padding: "11px", borderRadius: "12px", background: "rgba(67,214,170,0.14)", border: `1px solid ${COLOR.turquoise}66`, color: COLOR.turquoise, fontSize: "12px", fontWeight: 800, cursor: "pointer" }}
      >
        ✨ הצג המלצות בדרך
      </button>
    </div>
  );
}

function MapBadge({ text }: { text: string }) {
  return (
    <div style={{ position: "absolute", top: "10px", insetInlineStart: "10px", background: "rgba(10,20,40,0.85)", border: `1px solid ${COLOR.cardBorder}`, borderRadius: "10px", padding: "6px 10px", fontSize: "11px", color: COLOR.textSecondary, zIndex: 5 }}>
      {text}
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ textAlign: "center" }}>
      <div style={{ fontSize: "13px", fontWeight: 800, color: "#fff" }}>{value}</div>
      <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "1px" }}>{label}</div>
    </div>
  );
}

function SidePanel({ color, title, name, onClose, children }: { color: string; title: string; name: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ margin: "10px 16px 0", padding: "12px", borderRadius: "14px", background: "#12213f", border: `1px solid ${color}55`, display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>{title}</div>
        <div style={{ fontSize: "13px", fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
        <div style={{ marginTop: "6px" }}>{children}</div>
      </div>
      <button type="button" onClick={onClose} aria-label="סגירה" style={{ width: "28px", height: "28px", borderRadius: "50%", background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", cursor: "pointer", flexShrink: 0 }}>
        ✕
      </button>
    </div>
  );
}

function TripStopsList({ sortedStops, selectedId, onSelect, onEdit }: { sortedStops: TripStop[]; selectedId: string | null; onSelect: (id: string) => void; onEdit: (s: TripStop) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      {sortedStops.map((s, i) => {
        const prev = sortedStops[i - 1];
        // בין כל שתי תחנות (עם קואורדינטות אמיתיות לשתיהן): מרחק/זמן-נסיעה
        // משוערים — מתויגים ככאלה, לא כברירת-נתון-אמיתי.
        const leg = prev && prev.lat != null && prev.lon != null && s.lat != null && s.lon != null ? haversineKm({ lat: prev.lat, lon: prev.lon }, { lat: s.lat, lon: s.lon }) : null;
        return (
          <div key={s.id}>
            {leg != null ? (
              <div style={{ display: "flex", alignItems: "center", gap: "5px", padding: "0 12px 6px 34px", fontSize: "11.5px", color: COLOR.textSecondary }}>
                <span aria-hidden style={{ color: COLOR.textMuted }}>↓</span>
                <span>כ-{formatKm(leg)} · כ-{formatMinutes(estimatedMinutesForKm(leg))} נסיעה (משוער, קו אווירי)</span>
              </div>
            ) : null}
            <div
              onClick={() => onEdit(s)}
              onMouseDown={() => onSelect(s.id)}
              style={{ display: "flex", alignItems: "center", gap: "10px", padding: "12px", borderRadius: "14px", background: "#12213f", border: `1px solid ${selectedId === s.id ? COLOR.purple : COLOR.cardBorder}`, boxShadow: selectedId === s.id ? `0 0 0 1px ${COLOR.purple}55` : "none", cursor: "pointer" }}
            >
              <span style={{ width: "26px", height: "26px", borderRadius: "50%", background: `${DAY_COLORS[i % DAY_COLORS.length]}33`, border: `1px solid ${DAY_COLORS[i % DAY_COLORS.length]}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "11px", fontWeight: 800, color: DAY_COLORS[i % DAY_COLORS.length], flexShrink: 0 }}>{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "13.5px", fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", gap: "5px" }}>
                  🏙️ {s.city}
                </div>
                <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "2px" }}>
                  {fmtRange(s.startDate, s.endDate)}
                  {s.hotel ? ` · 🏨 ${s.hotel}` : ""}
                  {s.lat == null ? " · מאתר מיקום..." : ""}
                </div>
              </div>
              <Link
                href={`/map/place/${encodeURIComponent(s.id)}`}
                aria-label={`פרטי ${s.city}`}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                style={{ width: "32px", height: "32px", margin: "-4px", borderRadius: "8px", color: COLOR.textSecondary, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "14px", textDecoration: "none", flexShrink: 0 }}
              >
                ⓘ
              </Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RecommendationsList({
  places,
  utilities,
  referenceCenter,
  selectedId,
  onSelectPoi,
  onSelectUtility,
  loading,
  widenSearch,
  onWiden,
  onChangeCategory,
  useRouteCenter,
  onUseRouteCenter,
  onRetry,
}: {
  places: NearbyPlace[];
  utilities: UtilityPlace[];
  referenceCenter: LatLon | null;
  selectedId: string | null;
  onSelectPoi: (p: NearbyPlace) => void;
  onSelectUtility: (p: UtilityPlace) => void;
  loading: boolean;
  widenSearch: boolean;
  onWiden: () => void;
  onChangeCategory: () => void;
  useRouteCenter: boolean;
  onUseRouteCenter: () => void;
  onRetry: () => void;
}) {
  if (!referenceCenter) return <div style={{ fontSize: "12px", color: COLOR.textMuted, textAlign: "center", padding: "16px 2px" }}>אין עדיין נקודת-ייחוס אמיתית (הוסיפו יעד או הרשו מיקום)</div>;
  if (loading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 12px", color: COLOR.textSecondary, fontSize: "11.5px" }}>
          <span aria-hidden data-essential-motion style={{ width: "14px", height: "14px", borderRadius: "50%", border: `2px solid ${COLOR.purple}55`, borderTopColor: COLOR.purple, animation: "dp-spin 0.8s linear infinite" }} />
          מחפש מקומות אמיתיים בקרבת מקום...
        </div>
        <style>{"@keyframes dp-spin { to { transform: rotate(360deg); } }"}</style>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "9px 12px", borderRadius: "12px", background: "#12213f", border: `1px solid ${COLOR.cardBorder}`, opacity: 1 - i * 0.22 }}>
            <span aria-hidden style={{ width: "9px", height: "9px", borderRadius: "50%", background: "rgba(255,255,255,0.12)", flexShrink: 0 }} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "5px" }}>
              <span aria-hidden style={{ height: "10px", width: "55%", borderRadius: "4px", background: "rgba(255,255,255,0.1)" }} />
              <span aria-hidden style={{ height: "8px", width: "35%", borderRadius: "4px", background: "rgba(255,255,255,0.06)" }} />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (places.length === 0 && utilities.length === 0) {
    return (
      <div style={{ padding: "14px 14px 16px", borderRadius: "14px", background: "#12213f", border: `1px solid ${COLOR.cardBorder}`, display: "flex", flexDirection: "column", gap: "10px", alignItems: "center", textAlign: "center" }}>
        <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#fff" }}>אין תוצאות תואמות לסינון הנוכחי</div>
        <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>אפשר לנסות אחת מהפעולות האמיתיות הבאות:</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center" }}>
          <button type="button" disabled={widenSearch} aria-pressed={widenSearch} onClick={onWiden} style={filterChipStyle(widenSearch, COLOR.purple)}>
            {widenSearch ? <span aria-hidden>✓ </span> : null}הגדל אזור חיפוש
          </button>
          <button type="button" onClick={onChangeCategory} style={filterChipStyle(false, COLOR.turquoise)}>
            שנה קטגוריה
          </button>
          <button type="button" disabled={useRouteCenter} aria-pressed={useRouteCenter} onClick={onUseRouteCenter} style={filterChipStyle(useRouteCenter, COLOR.turquoise)}>
            {useRouteCenter ? <span aria-hidden>✓ </span> : null}הצג מקומות קרובים למסלול
          </button>
          <button type="button" onClick={onRetry} style={filterChipStyle(false, COLOR.warning)}>
            נסה שוב
          </button>
        </div>
      </div>
    );
  }
  const rows = [
    ...places.map((p) => ({ id: `poi-${p.id}`, name: p.name, label: POI_CATEGORY_LABEL[p.category], icon: POI_CATEGORY_ICON[p.category], color: POI_CATEGORY_COLOR[p.category], km: haversineKm(referenceCenter, p), openingHours: undefined as string | undefined, onClick: () => onSelectPoi(p) })),
    ...utilities.map((p) => ({ id: `util-${p.id}`, name: p.name, label: UTILITY_CATEGORY_LABEL[p.category], icon: UTILITY_CATEGORY_ICON[p.category], color: UTILITY_CATEGORY_COLOR[p.category], km: haversineKm(referenceCenter, p), openingHours: p.openingHours, onClick: () => onSelectUtility(p) })),
  ].sort((a, b) => a.km - b.km);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      {rows.map((r) => (
        <div
          key={r.id}
          role="button"
          tabIndex={0}
          aria-pressed={selectedId === r.id}
          aria-label={`${r.name}, ${r.label}, כ-${formatKm(r.km)} מהמסלול`}
          onClick={r.onClick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              r.onClick();
            }
          }}
          style={{ display: "flex", alignItems: "center", gap: "10px", padding: "11px 12px", borderRadius: "14px", background: "#12213f", border: `1px solid ${selectedId === r.id ? COLOR.purple : COLOR.cardBorder}`, boxShadow: selectedId === r.id ? `0 0 0 1px ${COLOR.purple}55` : "none", cursor: "pointer" }}>
          <span aria-hidden style={{ width: "26px", height: "26px", borderRadius: "50%", background: `${r.color}22`, border: `1px solid ${r.color}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "13px", flexShrink: 0 }}>{r.icon}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</div>
            <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "2px" }}>
              {r.label} · כ-{formatKm(r.km)} מהמסלול (קו אווירי, משוער){r.openingHours !== undefined ? ` · ${r.openingHours ?? "שעות לא ידועות"}` : ""}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

interface RoutePointForUI {
  id: string;
  lat: number;
  lon: number;
  label: string;
  kind: "stop" | "activity";
}

function DaysPlanList({
  tripId,
  selectedDaysSorted,
  allDays,
  activities,
  stops,
  dayColor,
  selectedId,
  onSelect,
  isSingleDaySelected,
  dayPrefs,
  resolvedStartPoint,
  resolvedEndPoint,
  onEditEndpoint,
  onOptimize,
  onMove,
  onMoveToDay,
  onTogglePriority,
  onOpenFullPlan,
  onFocusDay,
  versions,
  onStartSaveVersion,
  onRestoreVersion,
  onDeleteVersion,
}: {
  tripId: string | null;
  selectedDaysSorted: string[];
  allDays: string[];
  activities: Record<string, TripActivity[]>;
  stops: TripStop[];
  dayColor: (d: string) => string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  isSingleDaySelected: boolean;
  dayPrefs: { startPointId?: string; endPointId?: string; priorities?: Record<string, PointPriority> } | null;
  resolvedStartPoint: RoutePointForUI | null;
  resolvedEndPoint: RoutePointForUI | null;
  onEditEndpoint: (kind: "start" | "end") => void;
  onOptimize: () => void;
  onMove: (dayKey: string, id: string, dir: -1 | 1) => void;
  onMoveToDay: (activityId: string, fromDay: string, toDay: string) => void;
  onTogglePriority: (pointId: string, current: PointPriority | undefined) => void;
  onOpenFullPlan: (day: string) => void;
  onFocusDay: (day: string) => void;
  versions: { id: string; label: string; orderedIds: string[] }[];
  onStartSaveVersion: () => void;
  onRestoreVersion: (orderedIds: string[]) => void;
  onDeleteVersion: (id: string) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {isSingleDaySelected ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" onClick={() => onEditEndpoint("start")} style={{ flex: 1, display: "flex", alignItems: "center", gap: "6px", padding: "8px 10px", borderRadius: "10px", background: "rgba(34,197,94,0.1)", border: `1px solid ${START_COLOR}55`, cursor: "pointer" }}>
              <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", background: START_COLOR, flexShrink: 0 }} />
              <div style={{ minWidth: 0, textAlign: "start" }}>
                <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>נקודת התחלה</div>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{resolvedStartPoint?.label ?? "לא נקבעה"}</div>
              </div>
            </button>
            <button type="button" onClick={() => onEditEndpoint("end")} style={{ flex: 1, display: "flex", alignItems: "center", gap: "6px", padding: "8px 10px", borderRadius: "10px", background: "rgba(239,68,68,0.1)", border: `1px solid ${END_COLOR}55`, cursor: "pointer" }}>
              <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", background: END_COLOR, flexShrink: 0 }} />
              <div style={{ minWidth: 0, textAlign: "start" }}>
                <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>נקודת סיום</div>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{resolvedEndPoint?.label ?? "לא נקבעה"}</div>
              </div>
            </button>
          </div>
        </div>
      ) : (
        <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>
          מוצגים: התחלת {new Date(selectedDaysSorted[0]!).toLocaleDateString("he-IL", { day: "numeric", month: "short" })} → סוף {new Date(selectedDaysSorted[selectedDaysSorted.length - 1]!).toLocaleDateString("he-IL", { day: "numeric", month: "short" })}
        </div>
      )}

      {selectedDaysSorted.map((d) => {
        const dayActs = sortActivities(activities[d] ?? []);
        const stop = stops.find((s) => d >= s.startDate && d <= s.endDate);
        const dd = new Date(d);
        return (
          <div key={d}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "6px" }}>
              <span aria-hidden style={{ width: "9px", height: "9px", borderRadius: "50%", background: dayColor(d), flexShrink: 0 }} />
              <button
                type="button"
                onClick={() => onFocusDay(d)}
                aria-label={`מיקוד ביום ${dd.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "short" })}`}
                style={{ fontSize: "11.5px", fontWeight: 800, color: "#fff", background: "none", border: "none", padding: 0, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: "2px", textDecorationColor: "rgba(255,255,255,0.35)" }}
              >
                {dd.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "short" })}
              </button>
              {stop ? <span style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>· {stop.city}</span> : null}
            </div>
            {dayActs.length === 0 ? (
              <div style={{ fontSize: "11px", color: COLOR.textMuted, padding: "2px 8px 8px" }}>אין פעילויות ליום הזה</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                {isSingleDaySelected && dayActs.filter((a) => a.lat != null).length >= 2 ? (
                  <button type="button" onClick={onOptimize} style={{ alignSelf: "flex-start", padding: "6px 10px", borderRadius: "8px", background: "rgba(67,214,170,0.14)", border: `1px solid ${ACTIVITY_COLOR}55`, color: ACTIVITY_COLOR, fontSize: "10.5px", fontWeight: 800, cursor: "pointer", marginBottom: "2px" }}>
                    ⇄ מיטוב סדר לפי מרחק (heuristic, לא ניתוב-כבישים אמיתי)
                  </button>
                ) : null}
                {(() => {
                  const geocoded = dayActs.filter((a) => a.lat != null);
                  return dayActs.flatMap((a, i) => {
                    const priority = dayPrefs?.priorities?.[a.id];
                    const orderNum = a.lat != null ? geocoded.findIndex((g) => g.id === a.id) + 1 : null;
                    const elements: React.ReactNode[] = [];
                    // בין כל שתי תחנות עוקבות (עם קואורדינטות אמיתיות
                    // לשתיהן): מרחק/זמן-נסיעה משוערים (Haversine, לא ניתוב-
                    // כבישים) + שעת-יציאה מוצעת (משוער, מחושבת אחורה משעת-
                    // ההגעה האמיתית שהוזנה) + שעת-הגעה מתוכננת (אמיתית,
                    // כפי שהוזנה) — לפי דרישה מפורשת שלא להציג משוער כאמיתי.
                    if (i > 0) {
                      const prev = dayActs[i - 1]!;
                      if (prev.lat != null && prev.lon != null && a.lat != null && a.lon != null) {
                        const legKm = haversineKm({ lat: prev.lat, lon: prev.lon }, { lat: a.lat, lon: a.lon });
                        const legMin = estimatedMinutesForKm(legKm);
                        const suggestedDeparture = subtractMinutesFromTime(a.time, legMin);
                        elements.push(
                          <div key={`conn-${a.id}`} style={{ display: "flex", alignItems: "center", gap: "5px", padding: "1px 10px 1px 30px", fontSize: "11.5px", color: COLOR.textSecondary }}>
                            <span aria-hidden style={{ color: COLOR.textMuted }}>↓</span>
                            <span>
                              כ-{formatKm(legKm)} · כ-{formatMinutes(legMin)} נסיעה (משוער)
                              {suggestedDeparture ? ` · יציאה מוצעת ${suggestedDeparture} (משוער)` : ""} · הגעה מתוכננת {a.time}
                            </span>
                          </div>,
                        );
                      }
                    }
                    elements.push(
                      <div key={a.id} onClick={() => onSelect(a.id)} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 10px", borderRadius: "10px", background: "#12213f", border: `1px solid ${selectedId === a.id ? COLOR.purple : COLOR.cardBorder}`, cursor: a.lat != null ? "pointer" : "default" }}>
                        {orderNum != null ? (
                          <span style={{ width: "18px", height: "18px", borderRadius: "50%", background: `${ACTIVITY_COLOR}33`, border: `1px solid ${ACTIVITY_COLOR}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "9px", fontWeight: 800, color: ACTIVITY_COLOR, flexShrink: 0 }}>{orderNum}</span>
                        ) : null}
                        <span style={{ fontSize: "10.5px", fontWeight: 700, color: COLOR.purpleText, minWidth: "32px" }}>{a.time}</span>
                      {/* אזור הטקסט הוא כפתור שקוף (בלי onClick משלו — הלחיצה "מבעבעת" לשורה),
                          כך שמקלדת וקורא מסך מגיעים לבחירת הפעילות בלי לקנן כפתורים זה בתוך זה. */}
                      <button
                        type="button"
                        aria-disabled={a.lat == null}
                        aria-pressed={selectedId === a.id}
                        aria-label={`${a.time ? a.time + " " : ""}${a.title}${a.location ? ", " + a.location : ""}${a.lat == null ? " (אין מיקום במפה)" : ""}`}
                        style={{ flex: 1, minWidth: 0, background: "none", border: "none", padding: 0, margin: 0, textAlign: "start", font: "inherit", color: "inherit", cursor: "inherit" }}
                      >
                        <div style={{ fontSize: "12px", fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.title}</div>
                        {a.location ? <div style={{ fontSize: "9.5px", color: COLOR.textSecondary }}>{a.location}</div> : null}
                      </button>
                      {isSingleDaySelected ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePriority(a.id, priority);
                          }}
                          style={{ ...miniHitAreaStyle, cursor: "pointer", flexShrink: 0 }}
                        >
                          <span style={{ padding: "3px 7px", borderRadius: "999px", background: priority ? `${PRIORITY_COLOR[priority]}22` : "rgba(255,255,255,0.05)", border: `1px solid ${priority ? PRIORITY_COLOR[priority] : COLOR.cardBorder}`, color: priority ? PRIORITY_COLOR[priority] : COLOR.textMuted, fontSize: "9px", fontWeight: 700 }}>
                            {priority ? PRIORITY_LABEL[priority] : "עדיפות"}
                          </span>
                        </button>
                      ) : null}
                      {/* אזור-לחיצה שקוף של 24×24 לכל חץ (WCAG 2.5.8) סביב אותו חץ גלוי
                          בגודל 20×16. ה-margin השלילי "מחזיר" את הגובה והרוחב הנוספים לתוך הריפוד/הרווח
                          של השורה, כך שגובה השורה לא משתנה. */}
                      <div style={{ display: "flex", flexDirection: "column", flexShrink: 0, marginBlock: "-7px", marginInline: "-2px" }} onClick={(e) => e.stopPropagation()}>
                        <button type="button" onClick={() => onMove(d, a.id, -1)} disabled={i === 0} aria-label={`הזזת ${a.title} מעלה בסדר`} style={{ ...miniHitAreaStyle, cursor: i === 0 ? "default" : "pointer" }}>
                          <span aria-hidden style={miniArrowStyle(i === 0)}>↑</span>
                        </button>
                        <button type="button" onClick={() => onMove(d, a.id, 1)} disabled={i === dayActs.length - 1} aria-label={`הזזת ${a.title} מטה בסדר`} style={{ ...miniHitAreaStyle, cursor: i === dayActs.length - 1 ? "default" : "pointer" }}>
                          <span aria-hidden style={miniArrowStyle(i === dayActs.length - 1)}>↓</span>
                        </button>
                      </div>
                      {allDays.length > 1 ? (
                        <select
                          value=""
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            if (e.target.value) onMoveToDay(a.id, d, e.target.value);
                          }}
                          aria-label="העברה ליום אחר"
                          style={{ background: "#0e1930", border: `1px solid ${COLOR.cardBorder}`, color: COLOR.textMuted, fontSize: "9px", borderRadius: "6px", padding: "2px", flexShrink: 0 }}
                        >
                          <option value="">העבר ליום...</option>
                          {allDays
                            .filter((other) => other !== d)
                            .map((other) => (
                              <option key={other} value={other}>
                                {fmtShortDate(other)}
                              </option>
                            ))}
                        </select>
                      ) : null}
                      </div>,
                    );
                    return elements;
                  });
                })()}
              </div>
            )}
            {tripId ? (
              <button type="button" onClick={() => onOpenFullPlan(d)} style={{ marginTop: "6px", padding: "8px", borderRadius: "10px", background: "rgba(138,90,223,0.14)", border: `1px solid ${COLOR.purple}40`, color: COLOR.purpleText, fontSize: "11px", fontWeight: 700, cursor: "pointer", width: "100%" }}>
                פתיחת התוכנית המלאה ליום זה ←
              </button>
            ) : null}
          </div>
        );
      })}

      {isSingleDaySelected ? (
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
            <span style={{ fontSize: "11px", fontWeight: 800, color: "#fff" }}>גרסאות שמורות של סדר היום</span>
            <button type="button" onClick={onStartSaveVersion} style={{ fontSize: "10px", fontWeight: 700, color: COLOR.purpleText, background: "none", border: "none", cursor: "pointer" }}>
              + שמירת גרסה
            </button>
          </div>
          {versions.length === 0 ? (
            <div style={{ fontSize: "10.5px", color: COLOR.textMuted }}>אין עדיין גרסאות שמורות ליום הזה</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              {versions.map((v) => (
                <div key={v.id} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "10px", background: "#12213f", border: `1px solid ${COLOR.cardBorder}` }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: "11px", color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.label}</span>
                  <button type="button" onClick={() => onRestoreVersion(v.orderedIds)} style={{ fontSize: "10px", fontWeight: 700, color: COLOR.turquoise, background: "none", border: "none", cursor: "pointer" }}>
                    שחזור
                  </button>
                  <button type="button" onClick={() => onDeleteVersion(v.id)} style={{ fontSize: "10px", fontWeight: 700, color: COLOR.danger, background: "none", border: "none", cursor: "pointer" }}>
                    מחיקה
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

// הכפתור עצמו שקוף ובגודל 24×24 לפחות (אזור-לחיצה, WCAG 2.5.8); המראה הגלוי
// נמצא ב-span שבתוכו, כך שהגודל הנראה לא משתנה.
const miniHitAreaStyle: React.CSSProperties = { minWidth: "24px", minHeight: "24px", padding: 0, margin: 0, background: "transparent", border: "none", display: "flex", alignItems: "center", justifyContent: "center" };

function miniArrowStyle(disabled: boolean): React.CSSProperties {
  return { width: "20px", height: "16px", borderRadius: "5px", background: "rgba(255,255,255,0.06)", border: `1px solid ${COLOR.cardBorder}`, color: disabled ? COLOR.textMuted : "#fff", fontSize: "9px", display: "flex", alignItems: "center", justifyContent: "center" };
}

function EndpointPickerSheet({
  kind,
  points,
  search,
  searchLoading,
  onSearchChange,
  onSearchSubmit,
  onPick,
  onUseCurrentLocation,
  onClose,
}: {
  kind: "start" | "end";
  points: RoutePointForUI[];
  search: string;
  searchLoading: boolean;
  onSearchChange: (v: string) => void;
  onSearchSubmit: () => void;
  onPick: (id: string) => void;
  onUseCurrentLocation?: () => void;
  onClose: () => void;
}) {
  const dialogRef = useDialog(onClose);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={kind === "start" ? "בחירת נקודת התחלה" : "בחירת נקודת סיום"} tabIndex={-1} style={{ position: "relative", width: "100%", maxWidth: "480px", background: "#0e1930", borderTop: `1px solid ${COLOR.cardBorder}`, borderTopLeftRadius: "20px", borderTopRightRadius: "20px", padding: "16px", maxHeight: "70vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px" }}>
        <div style={{ fontSize: "14px", fontWeight: 800, color: "#fff" }}>{kind === "start" ? "בחירת נקודת התחלה" : "בחירת נקודת סיום"}</div>
        {onUseCurrentLocation ? (
          <button type="button" onClick={onUseCurrentLocation} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px", borderRadius: "10px", background: "rgba(255,255,255,0.05)", border: `1px solid ${COLOR.cardBorder}`, color: "#fff", fontSize: "12.5px", fontWeight: 700, cursor: "pointer" }}>
            ◎ מיקום נוכחי (GPS אמיתי)
          </button>
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {points.map((p) => (
            <button key={p.id} type="button" onClick={() => onPick(p.id)} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px", borderRadius: "10px", background: "#12213f", border: `1px solid ${COLOR.cardBorder}`, color: "#fff", fontSize: "12.5px", fontWeight: 700, cursor: "pointer", textAlign: "start" }}>
              {p.kind === "stop" ? "🏨" : "📍"} {p.label}
            </button>
          ))}
        </div>
        <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "4px" }}>או כתובת אחרת:</div>
        <div style={{ display: "flex", gap: "6px" }}>
          <input value={search} onChange={(e) => onSearchChange(e.target.value)} placeholder="למשל: מלון בבנגקוק" style={{ ...inputStyle, flex: 1 }} />
          <button type="button" onClick={onSearchSubmit} disabled={!search.trim() || searchLoading} style={panelActionBtnStyle(COLOR.purple, !search.trim() || searchLoading)}>
            {searchLoading ? "..." : "אישור"}
          </button>
        </div>
      </div>
    </div>
  );
}
