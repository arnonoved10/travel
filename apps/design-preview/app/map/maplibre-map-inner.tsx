"use client";

import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// באג אמיתי שדווח ("כתוב ערים הפוך") ואומת בצילום-מסך: שמות-מקומות בעברית
// (נתניה, רמלה, אשדוד, ירושלים...) הוצגו הפוכים לגמרי על המפה, בעוד שמות
// בערבית הוצגו נכון — בדיוק התופעה המתועדת ב-MapLibre GL: בלי RTL text
// plugin, הספרייה לא מיישמת את אלגוריתם ה-bidi הרגיל לעברית (יש לה טיפול
// מובנה חלקי לצורות-חיבור בערבית, אין מקביל לעברית). התיקון הרשמי-
// המתועד: maplibregl.setRTLTextPlugin עם ה-plugin החיצוני. נרשם פעם אחת
// בלבד ברמת-המודול (לא בכל מאונט-רכיב) — קריאה שנייה אחרי שכבר "loaded"
// זורקת שגיאה.
// הקובץ מוגש מהאתר עצמו (public/vendor), לא מ-CDN חיצוני: עותק מדויק של
// @mapbox/mapbox-gl-rtl-text@0.3.0 מתוך חבילת ה-npm (שנבדקה מול ה-integrity
// של ה-registry), כדי שקוד שרץ ב-worker של המפה לא יגיע ממקור צד-שלישי
// שאינו נבדק. עדכון גרסה = החלפת התיקייה ושינוי הנתיב כאן.
if (typeof window !== "undefined" && maplibregl.getRTLTextPluginStatus() === "unavailable") {
  maplibregl.setRTLTextPlugin("/vendor/mapbox-gl-rtl-text-0.3.0/mapbox-gl-rtl-text.js", true).catch(() => {});
}

// משתמש שביקש להפחית תנועה (הגדרת מערכת) — תנועות-המצלמה מתבצעות מיד.
function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * מפה תלת-ממדית אמיתית ואינטראקטיבית (design-preview בלבד) — MapLibre GL
 * JS (ספרייה חופשית, קוד-פתוח, ללא מפתח API) על אריחי-וקטור של
 * OpenFreeMap (openfreemap.org — שירות חינמי לגמרי, ללא הרשמה, ללא
 * הגבלת-בקשות; הסגנון "liberty" תומך בהטיה תלת-ממדית ובהגבהת-בניינים
 * מובנית). מחליף את המפה הדו-ממדית הקודמת (Leaflet, עדיין ב-
 * leaflet-map-inner.tsx אך לא בשימוש יותר) — לפי בקשה מפורשת למפה
 * תלת-ממדית. קובץ "use client" נפרד (נוגע ב-window/document), נטען דרך
 * next/dynamic עם ssr:false מתוך page.tsx, באותו עיקרון בדיוק כמו הגרסה
 * הקודמת.
 */

export interface MapPoint3D {
  id: string;
  lat: number;
  lon: number;
  label: string;
  sublabel?: string;
  color: string;
  isSelected?: boolean;
  order?: number;
  /** מוצג כסמן, אבל לא משתתף בקו-המסלול ולא בהתמקדות-אוטומטית — משמש
   * ל"מיקום שנבחר" בלחיצה חופשית על המפה, כדי לא לגרור פתאום את המצלמה
   * או לחבר קו-מסלול אליו. */
  excludeFromRoute?: boolean;
  /** תווית תמיד פתוחה (לא רק בלחיצה) — לנקודות-התחלה/סיום בלבד, כדי
   * שהכיתוב "התחלה"/"סיום" יהיה ברור תמיד. כל שאר הסמנים מוצגים כברירת-
   * מחדל כעיגול קומפקטי (מספר-סדר בלבד) ונפתחים לתווית מלאה רק בלחיצה —
   * זה מונע חפיפת-תוויות כשכמה תחנות קרובות זו לזו. */
  alwaysExpanded?: boolean;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function DesignPreviewMapLibre({
  points,
  routeColor = "#8a5adf",
  pitch,
  onSelect,
  onMapClick,
  fitSignal,
  initialCenter,
}: {
  points: MapPoint3D[];
  routeColor?: string;
  pitch: number;
  onSelect?: (id: string) => void;
  /** נלחץ במפה עצמה (לא על סמן) — משמש ל"בחירת מיקום על המפה" כשאין
   * עדיין נקודות/מסלול, כדי שהמפה תישאר שימושית גם ריקה. */
  onMapClick?: (lat: number, lon: number) => void;
  /** משתנה בכל פעם שרוצים "להתמקד מחדש" על כל הנקודות (למשל מעבר בין
   * "כל הטיול" ליום ספציפי) — לא רק כשמשתנה מספר הנקודות. */
  fitSignal: number;
  /** נקודת-פתיחה כשאין עדיין נקודות אמיתיות (למשל מיקום המשתמש בפועל) —
   * לא משפיעה יותר אחרי שיש נקודות (fitToPoints משתלט). */
  initialCenter?: { lat: number; lon: number; zoom?: number };
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const onSelectRef = useRef(onSelect);
  const onMapClickRef = useRef(onMapClick);
  const loadedRef = useRef(false);
  onSelectRef.current = onSelect;
  onMapClickRef.current = onMapClick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const first = points[0];
    const start = first ? { lat: first.lat, lon: first.lon, zoom: 10 } : initialCenter ?? { lat: 32.08, lon: 34.78, zoom: 8 };
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [start.lon, start.lat],
      zoom: start.zoom ?? 10,
      pitch,
      attributionControl: false,
      // תוויות הפקדים בעברית (לקורא-מסך ולטולטיפ) במקום ברירת-המחדל באנגלית.
      locale: {
        "NavigationControl.ZoomIn": "התקרבות",
        "NavigationControl.ZoomOut": "התרחקות",
        "NavigationControl.ResetBearing": "איפוס כיוון לצפון",
        "Map.Title": "מפה",
      },
    });
    // רק זום (+/-), בלי מצפן/איפוס-הטיה — נמנע מכפילות מבלבלת מול כפתורי-
    // הפעולה הצפים בצד (מיקום/סינון/שכבות), לפי דרישה מפורשת.
    map.addControl(new maplibregl.NavigationControl({ showCompass: false, showZoom: true }), "bottom-left");
    // לא AttributionControl המובנה: ב-viewport צר (נייד) הוא נפתח אוטומטית
    // למלבן-טקסט לבן שמכסה חלק ניכר מהמפה. קרדיט-קבוע ומצומצם משלנו
    // בתחתית המפה במקום זה — עדיין גלוי וחוקי (OpenFreeMap+OpenStreetMap),
    // רק לא תופס שטח. ר' ה-div הקטן שמתווסף בהמשך הקובץ.
    map.on("click", (e) => onMapClickRef.current?.(e.lngLat.lat, e.lngLat.lng));
    mapRef.current = map;
    map.on("load", () => {
      map.addSource("dp-route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      // צבע נגזר-נתונים לכל קטע (לא צבע-קבוע אחד לכל הקו) — כל קטע צבוע
      // בצבע הנקודה שממנה הוא יוצא, כדי לבטא חלוקה-לפי-יום/סדר גם על קו-
      // המסלול עצמו, לא רק על הסמנים.
      // קו מלא (לא מקווקו) ועבה-דיו לקריאות ברורה על מסך-נייד קטן — לפי
      // דרישה מפורשת ("עובי שקל לראות בטלפון").
      map.addLayer({ id: "dp-route-glow", type: "line", source: "dp-route", paint: { "line-color": ["get", "segColor"], "line-width": 11, "line-opacity": 0.22 }, layout: { "line-cap": "round", "line-join": "round" } });
      map.addLayer({ id: "dp-route-core", type: "line", source: "dp-route", paint: { "line-color": ["get", "segColor"], "line-width": 4.5, "line-opacity": 0.95 }, layout: { "line-cap": "round", "line-join": "round" } });
      loadedRef.current = true;
      syncRoute();
      syncMarkers();
      fitToPoints(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function syncRoute() {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource("dp-route") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const routePoints = points.filter((p) => !p.excludeFromRoute);
    const features: { type: "Feature"; geometry: { type: "LineString"; coordinates: [number, number][] }; properties: { segColor: string } }[] = [];
    for (let i = 1; i < routePoints.length; i++) {
      const a = routePoints[i - 1]!;
      const b = routePoints[i]!;
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [[a.lon, a.lat], [b.lon, b.lat]] },
        properties: { segColor: a.color || routeColor },
      });
    }
    // ה-cast הכרחי כי @types/geojson לא זמין כ-namespace גלובלי בהגדרות-
    // הטיפוסים של האפליקציה הזו (setData מצפה ל-GeoJSON.GeoJSON), אבל הצורה
    // בפועל היא FeatureCollection תקין לגמרי — MapLibre עצמו לא בודק את זה
    // בזמן-ריצה, רק ה-TS type הגלובלי חסר.
    src.setData({ type: "FeatureCollection", features } as Parameters<typeof src.setData>[0]);
  }

  function syncMarkers() {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    // הסמנים נבנים מחדש בכל שינוי (למשל בחירה) — אם הפוקוס היה על סמן,
    // מחזירים אותו לסמן החדש של אותה נקודה, כדי שמשתמש מקלדת לא "יאבד" מקום.
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const focusedId = active instanceof HTMLElement && markersRef.current.some((m) => m.getElement() === active) ? active.dataset.pointId ?? null : null;
    for (const m of markersRef.current) m.remove();
    let toFocus: HTMLElement | null = null;
    markersRef.current = points.map((p) => {
      const el = document.createElement("div");
      el.dataset.pointId = p.id;
      el.style.cssText = "display:flex;flex-direction:column;align-items:center;cursor:pointer;transform-origin:bottom center;";
      const dashed = p.excludeFromRoute ? "border-style:dashed;" : "";
      // תווית-קומפקטית-כברירת-מחדל חלה רק על נקודות-המסלול עצמן (תחנות/
      // פעילויות, שיכולות להיות רבות וקרובות זו-לזו) — סימונים-מותאמים-
      // אישית/המלצות/מקומות-שירות (excludeFromRoute) ממשיכים תמיד להציג
      // תווית מלאה, כמו קודם (יכולת קיימת, אסור למחוק).
      const expanded = p.isSelected || p.alwaysExpanded || p.excludeFromRoute;
      if (expanded) {
        // תווית מלאה — רק כשנבחר בלחיצה, או לנקודות התחלה/סיום (alwaysExpanded).
        el.innerHTML = `
          <div style="display:flex;align-items:center;gap:6px;padding:${p.isSelected ? "8px 13px" : "6px 11px"};border-radius:999px;background:${p.isSelected ? p.color : "#0e1930"};border:2px solid ${p.isSelected ? "#fff" : p.color};${dashed}box-shadow:0 4px 12px rgba(0,0,0,0.45);white-space:nowrap;max-width:180px;overflow:hidden;">
            ${p.order != null ? `<span style="width:18px;height:18px;border-radius:50%;background:rgba(255,255,255,0.28);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:#fff;flex-shrink:0;">${p.order}</span>` : ""}
            <span style="font-size:13px;font-weight:800;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.label)}</span>
            ${p.sublabel ? `<span style="font-size:10.5px;font-weight:700;color:${p.isSelected ? "rgba(255,255,255,0.85)" : p.color};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">· ${escapeHtml(p.sublabel)}</span>` : ""}
          </div>
        `;
      } else {
        // ברירת-מחדל: עיגול קומפקטי בלבד (מספר-סדר אם קיים) — בלי טקסט,
        // כדי שסמנים קרובים לא יחפפו זה על זה. לחיצה פותחת את הפירוט המלא
        // (isSelected הופך ל-true דרך onSelect).
        el.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:${p.color};border:2px solid #fff;${dashed}box-shadow:0 3px 8px rgba(0,0,0,0.4);">
            ${p.order != null ? `<span style="font-size:10.5px;font-weight:800;color:#fff;">${p.order}</span>` : ""}
          </div>
        `;
      }
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelectRef.current?.(p.id);
      });
      // נגישות: כל סמן הוא כפתור שאפשר להגיע אליו ב-Tab ולהפעיל ב-Enter/רווח,
      // עם שם המקום כתווית (גם כשמוצג רק מספר-סדר). אין שינוי במראה.
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", `${p.order != null ? `${p.order}. ` : ""}${p.label}${p.sublabel ? `, ${p.sublabel}` : ""}`);
      el.setAttribute("aria-pressed", p.isSelected ? "true" : "false");
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        onSelectRef.current?.(p.id);
      });
      if (focusedId === p.id) toFocus = el;
      return new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([p.lon, p.lat]).addTo(map);
    });
    (toFocus as HTMLElement | null)?.focus({ preventScroll: true });
  }

  function fitToPoints(instant = false) {
    const map = mapRef.current;
    const fitSet = points.filter((p) => !p.excludeFromRoute);
    if (!map || fitSet.length === 0) return;
    if (fitSet.length === 1) {
      map.easeTo({ center: [fitSet[0]!.lon, fitSet[0]!.lat], zoom: 12, duration: instant || prefersReducedMotion() ? 0 : 800 });
      return;
    }
    const bounds = fitSet.reduce((b, p) => b.extend([p.lon, p.lat] as [number, number]), new maplibregl.LngLatBounds([fitSet[0]!.lon, fitSet[0]!.lat], [fitSet[0]!.lon, fitSet[0]!.lat]));
    // padding יחסי לגובה-המפה בפועל (לא מספר-קבוע) — באג אמיתי שנמצא: 70px
    // קבוע מול מפה בגובה ~175px אכל כ-80% מהגובה כ"ריפוד" משני הצדדים,
    // מה שהכריח זום-החוצה קיצוני (עד רמת-מדינה) גם למסלול מצומצם מאוד.
    const containerH = map.getContainer().clientHeight || 175;
    const containerW = map.getContainer().clientWidth || 310;
    const padding = Math.max(40, Math.min(56, Math.round(Math.min(containerH, containerW) * 0.2)));
    map.fitBounds(bounds, { padding, duration: instant || prefersReducedMotion() ? 0 : 800, maxZoom: 15 });
  }

  const pointsKey = points.map((p) => `${p.id}:${p.lat}:${p.lon}:${p.isSelected}:${p.order}:${p.excludeFromRoute}:${p.alwaysExpanded}:${p.color}`).join("|");
  useEffect(() => {
    syncRoute();
    syncMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey, routeColor]);

  useEffect(() => {
    fitToPoints();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  useEffect(() => {
    mapRef.current?.easeTo({ pitch, duration: prefersReducedMotion() ? 0 : 500 });
  }, [pitch]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      {/* קרדיט חוקי, קבוע וקצר — לא נפתח/נסגר, לא מכסה את המפה. תוכן
          הקרדיט זהה למקור-הנתונים האמיתי (OpenFreeMap + OpenStreetMap). */}
      <div
        style={{
          position: "absolute",
          bottom: "2px",
          insetInlineEnd: "4px",
          fontSize: "8px",
          lineHeight: 1.2,
          color: "rgba(20,20,20,0.65)",
          background: "rgba(255,255,255,0.55)",
          padding: "1px 4px",
          borderRadius: "4px",
          pointerEvents: "none",
          zIndex: 2,
          whiteSpace: "nowrap",
        }}
      >
        © OpenFreeMap, OpenStreetMap
      </div>
    </div>
  );
}
