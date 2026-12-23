"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, PillTabs, Card, PrimaryButton, SecondaryButton, HeartIcon, PinIcon, NavigateIcon, COLOR, SPACE } from "../design-system";
import { saveActivity, type TripActivity } from "../trip-content";
import { today, nextId } from "../wallet-data";
import { currentScopeTripId } from "../trips-data";
import { useSubmitLock } from "../use-submit-lock";
import { nearbyPlacesAction, type NearbyPlace } from "../actions";
import { nearbyUtilityPlacesAction, type UtilityPlaceCategory } from "../map/utility-places-actions";
import { haversineKm, formatKm, type LatLon } from "../map/geo-utils";

type PlaceCategory = NearbyPlace["category"] | UtilityPlaceCategory;

const UTILITY_CATEGORIES: UtilityPlaceCategory[] = ["parking", "fuel", "atm", "pharmacy", "ev_charging", "toilets"];

/** אותן תוויות כמו במסך המפה (POI_CATEGORY_LABEL/UTILITY_CATEGORY_LABEL ב-map/page.tsx). */
const CATEGORY_LABEL: Record<PlaceCategory, string> = {
  cafe: "בית קפה",
  restaurant: "מסעדה",
  bar: "בר",
  viewpoint: "תצפית",
  attraction: "אטרקציה",
  parking: "חניה",
  fuel: "דלק",
  atm: "כספומט",
  pharmacy: "בית מרקחת",
  ev_charging: "טעינת רכב חשמלי",
  toilets: "שירותים",
};
const CATEGORY_ORDER = Object.keys(CATEGORY_LABEL) as PlaceCategory[];

const ACTIVITY_CATEGORY: Record<PlaceCategory, TripActivity["category"]> = {
  cafe: "אוכל",
  restaurant: "אוכל",
  bar: "אוכל",
  viewpoint: "אתר",
  attraction: "אתר",
  parking: "עוד",
  fuel: "עוד",
  atm: "עוד",
  pharmacy: "עוד",
  ev_charging: "עוד",
  toilets: "עוד",
};

interface ShownPlace {
  key: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lon: number;
  distanceKm: number;
  openingHours?: string;
}

type Status =
  | { kind: "locating" }
  | { kind: "unsupported" }
  | { kind: "denied" }
  | { kind: "position-error" }
  | { kind: "loading"; origin: LatLon }
  | { kind: "ready"; origin: LatLon; places: ShownPlace[] }
  | { kind: "error"; origin: LatLon };

// מערך-ריק יציב (לא [] חדש בכל רינדור) — כדי שה-useMemo שתלוי ב-places לא יחושב מחדש סתם.
const NO_PLACES: ShownPlace[] = [];
type Filter = "all" | PlaceCategory;

function directionsUrl(from: LatLon, to: LatLon): string {
  return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${from.lat}%2C${from.lon}%3B${to.lat}%2C${to.lon}`;
}

/** מסך "המלצות בסביבה" (31) — מקומות אמיתיים סביב מיקום המכשיר, מאותו
 * מקור בדיוק כמו מסך המפה (Overpass/OpenStreetMap דרך nearbyPlacesAction
 * ו-nearbyUtilityPlacesAction). מרחק אווירי (Haversine) מהמשתמש, ממוין
 * מהקרוב לרחוק. "שמור לתוכנית הטיול" הופך מקומות מסומנים לפעילויות ביומן
 * היום (trip-content.ts). אין קישור ל-/map/place/[id] — הדף הזה תומך רק
 * במזהי-עצירות של הטיול, לא במזהי OSM. */
export default function NearbyScreen() {
  const router = useRouter();
  const saveLock = useSubmitLock();
  const [status, setStatus] = useState<Status>({ kind: "locating" });
  const [filter, setFilter] = useState<Filter>("all");
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [elapsed, setElapsed] = useState(0);

  const fetchPlaces = useCallback(async (origin: LatLon) => {
    setStatus({ kind: "loading", origin });
    const [poi, util] = await Promise.allSettled([nearbyPlacesAction(origin.lat, origin.lon), nearbyUtilityPlacesAction(origin.lat, origin.lon, UTILITY_CATEGORIES)]);
    if (poi.status === "rejected" && util.status === "rejected") {
      setStatus({ kind: "error", origin });
      return;
    }
    const merged: ShownPlace[] = [];
    const seen = new Set<string>();
    const add = (p: { id: string; name: string; category: PlaceCategory; lat: number; lon: number; openingHours?: string }) => {
      const key = `${p.category}-${p.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({ key, name: p.name, category: p.category, lat: p.lat, lon: p.lon, openingHours: p.openingHours, distanceKm: haversineKm(origin, p) });
    };
    if (poi.status === "fulfilled") poi.value.forEach(add);
    if (util.status === "fulfilled") util.value.forEach(add);
    merged.sort((a, b) => a.distanceKm - b.distanceKm);
    setStatus({ kind: "ready", origin, places: merged });
  }, []);

  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus({ kind: "unsupported" });
      return;
    }
    setStatus({ kind: "locating" });
    setElapsed(0);
    navigator.geolocation.getCurrentPosition(
      (pos) => void fetchPlaces({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => setStatus({ kind: err.code === err.PERMISSION_DENIED ? "denied" : "position-error" }),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
  }, [fetchPlaces]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start geolocation on mount (external browser API)
    locate();
  }, [locate]);

  // מונה-שניות כדי שההמתנה (Overpass החינמי יכול לקחת ~10 שניות) תהיה גלויה.
  const isBusy = status.kind === "locating" || status.kind === "loading";
  useEffect(() => {
    if (!isBusy) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the elapsed counter when a new busy phase starts
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isBusy, status.kind]);

  const places = status.kind === "ready" ? status.places : NO_PLACES;
  const filterOptions = useMemo(() => {
    const counts = new Map<PlaceCategory, number>();
    for (const p of places) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    return [
      { key: "all" as Filter, label: `הכל (${places.length})` },
      ...CATEGORY_ORDER.filter((c) => counts.has(c)).map((c) => ({ key: c as Filter, label: `${CATEGORY_LABEL[c]} (${counts.get(c)})` })),
    ];
  }, [places]);
  const activeFilter: Filter = filterOptions.some((o) => o.key === filter) ? filter : "all";
  const shown = activeFilter === "all" ? places : places.filter((p) => p.category === activeFilter);

  function toggleLiked(key: string) {
    setLiked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // רק מקומות מסומנים שעדיין מופיעים בתוצאות (אחרי חיפוש-מחדש חלקם נעלמים).
  const likedInResults = places.filter((p) => liked.has(p.key)).length;

  function handleSaveToPlan() {
    const selected = places.filter((p) => liked.has(p.key));
    if (selected.length === 0 || !saveLock.lock()) return;
    const tripId = currentScopeTripId();
    for (const p of selected) {
      saveActivity(tripId, today(), { id: nextId("act"), time: "12:00", durationLabel: "שעה", title: p.name, category: ACTIVITY_CATEGORY[p.category], location: p.name, notes: "נוסף ממסך המלצות בסביבה" });
    }
    router.push("/planner");
  }

  const muted = { fontSize: "12.5px", color: COLOR.textSecondary, textAlign: "center" as const, lineHeight: 1.6 };

  return (
    <ScreenShell>
      <ScreenHeader title="המלצות בסביבה" subtitle="מקומות אמיתיים מ-OpenStreetMap סביב המיקום שלך" action={<PinIcon />} />

      {status.kind === "locating" || status.kind === "loading" ? (
        <Card style={{ textAlign: "center" }}>
          <div role="status" aria-live="polite" style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>
            {status.kind === "locating" ? "מאתר את המיקום שלך..." : "מחפש מקומות בסביבה..."}
          </div>
          <div style={{ ...muted, marginTop: "4px" }}>
            {status.kind === "loading" ? `שירות המפות החינמי עשוי לקחת עד כ-15 שניות (${elapsed} שנ')` : `${elapsed} שנ'`}
          </div>
          <div style={{ height: "4px", borderRadius: "999px", background: COLOR.cardElevated, marginTop: SPACE.md, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${Math.min(95, (elapsed / 15) * 100)}%`, background: COLOR.primary, transition: "width 1s linear" }} />
          </div>
          {/* אם חלון ההרשאה נסגר בלי בחירה, חלק מהדפדפנים לא מדווחים כלום — לא משאירים את המשתמש תקוע. */}
          {status.kind === "locating" && elapsed >= 20 ? (
            <div style={{ ...muted, marginTop: SPACE.md }}>
              זה לוקח יותר מהרגיל. אם הדפדפן ביקש הרשאת מיקום, יש לאשר אותה.
              <SecondaryButton onClick={locate} style={{ marginTop: SPACE.sm }}>ניסיון חוזר</SecondaryButton>
            </div>
          ) : null}
        </Card>
      ) : null}

      {status.kind === "unsupported" ? <Card style={muted}>המכשיר או הדפדפן אינם תומכים באיתור מיקום, ולכן אי אפשר להציג מקומות בסביבה.</Card> : null}
      {status.kind === "denied" ? (
        <Card style={muted}>
          ההרשאה לאיתור מיקום נדחתה. כדי לראות מקומות בסביבה, יש לאפשר גישה למיקום בהגדרות הדפדפן ולנסות שוב.
          <SecondaryButton onClick={locate} style={{ marginTop: SPACE.md }}>ניסיון חוזר</SecondaryButton>
        </Card>
      ) : null}
      {status.kind === "position-error" ? (
        <Card style={muted}>
          לא הצלחנו לקבל את המיקום שלך כרגע (אין קליטה או שהזמן הקצוב עבר).
          <SecondaryButton onClick={locate} style={{ marginTop: SPACE.md }}>ניסיון חוזר</SecondaryButton>
        </Card>
      ) : null}
      {status.kind === "error" ? (
        <Card style={muted}>
          החיפוש נכשל — ייתכן שאין חיבור לאינטרנט.
          <SecondaryButton onClick={() => void fetchPlaces(status.origin)} style={{ marginTop: SPACE.md }}>ניסיון חוזר</SecondaryButton>
        </Card>
      ) : null}
      {status.kind === "ready" && places.length === 0 ? (
        <Card style={muted}>
          לא נמצאו מקומות בסביבה. ייתכן שבאזור אין מקומות ממופים, או ששירות המפות החינמי עמוס כרגע.
          <SecondaryButton onClick={() => void fetchPlaces(status.origin)} style={{ marginTop: SPACE.md }}>חיפוש חוזר</SecondaryButton>
        </Card>
      ) : null}

      {status.kind === "ready" && places.length > 0 ? (
        <>
          <PillTabs options={filterOptions} value={activeFilter} onChange={setFilter} />
          <div style={{ fontSize: "10.5px", color: COLOR.textSecondary }}>מרחק בקו אווירי מהמיקום שלך, מהקרוב לרחוק</div>
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
            {shown.map((p) => (
              <Card key={p.key} style={{ display: "flex", alignItems: "center", gap: SPACE.md }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                  <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>
                    {CATEGORY_LABEL[p.category]} · {formatKm(p.distanceKm)}
                  </div>
                  {p.openingHours ? (
                    <div dir="ltr" style={{ fontSize: "10.5px", color: COLOR.textSecondary, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.openingHours}</div>
                  ) : null}
                </div>
                <a
                  href={directionsUrl(status.origin, p)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`ניווט אל ${p.name}`}
                  style={{ width: "34px", height: "34px", borderRadius: "50%", border: `1px solid ${COLOR.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                >
                  <NavigateIcon size={16} />
                </a>
                <button type="button" onClick={() => toggleLiked(p.key)} aria-pressed={liked.has(p.key)} aria-label={liked.has(p.key) ? `הסרת ${p.name} מהמועדפים` : `הוספת ${p.name} למועדפים`} style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", display: "flex", flexShrink: 0 }}>
                  <HeartIcon size={17} filled={liked.has(p.key)} color={liked.has(p.key) ? COLOR.danger : undefined} />
                </button>
              </Card>
            ))}
          </div>
          <SecondaryButton onClick={locate}>רענון לפי המיקום הנוכחי</SecondaryButton>
          <PrimaryButton onClick={handleSaveToPlan} disabled={likedInResults === 0}>
            {likedInResults > 0 ? `שמירת ${likedInResults} מקומות לתוכנית הטיול` : "סמנו מקומות בלב כדי לשמור לתוכנית"}
          </PrimaryButton>
        </>
      ) : null}
    </ScreenShell>
  );
}
