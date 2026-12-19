"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ScreenShell, PageTitle, Card, SearchIcon, ClockIcon, SuitcaseIcon, PinIcon, DocumentIcon, ChevronIcon, CloseIcon, COLOR, SPACE, RADIUS } from "../design-system";
import { allTrips, activeTrip, currentScopeTripId, disambiguatedTripName, type DemoTrip } from "../trips-data";
import { loadStops, loadActivities, type TripStop, type TripActivity } from "../trip-content";
import { loadBookings, CATEGORY_LABEL, type Booking } from "../bookings-data";
import { loadJSON, saveJSON, tripScopedKey, formatMoney, SK, type Expense, type DocumentEntry } from "../wallet-data";
import { COUNTRY_BY_CODE } from "../country-currency-data";

/** מסך "חיפוש" — חיפוש אמיתי בתוכן של המשתמש (localStorage בלבד):
 * טיולים, מקומות (תחנות-מסלול + פעילויות, בכל הטיולים — trip-content.ts
 * מקבל tripId מפורש), הזמנות והוצאות (תלויי-טיול דרך currentScopeTripId,
 * ולכן מהטיול הנוכחי בלבד — גם מסכי-היעד שלהן, /bookings/[id] ועריכת-
 * הוצאה, קוראים רק מהטיול הנוכחי), ומסמכים (גלובליים לחשבון). */

const CATEGORIES = [
  { key: "all", label: "הכל", icon: SearchIcon },
  { key: "trips", label: "טיולים", icon: SuitcaseIcon },
  { key: "places", label: "מקומות", icon: PinIcon },
  { key: "bookings", label: "הזמנות", icon: DocumentIcon },
  { key: "expenses", label: "הוצאות", icon: DocumentIcon },
  { key: "documents", label: "מסמכים", icon: DocumentIcon },
] as const;
type CategoryKey = (typeof CATEGORIES)[number]["key"];
type ResultCategory = Exclude<CategoryKey, "all">;

const SK_RECENT_SEARCHES = "design-preview-recent-searches-v1";
const MAX_RECENT = 8;
const PREVIEW_PER_GROUP = 5;

const DOCUMENT_KIND_LABEL: Record<DocumentEntry["kind"], string> = {
  insurance: "ביטוח",
  passport: "דרכון",
  flight: "טיסה",
  hotel: "מלון",
  other: "אחר",
};

interface SearchData {
  trips: DemoTrip[];
  stopsByTrip: Record<string, TripStop[]>;
  activitiesByTrip: Record<string, Record<string, TripActivity[]>>;
  scopeTripId: string;
  scopeTripName: string | null;
  bookings: Booking[];
  expenses: Expense[];
  documents: DocumentEntry[];
}

interface SearchResult {
  key: string;
  category: ResultCategory;
  title: string;
  subtitle: string;
  href: string;
}

function loadSearchData(): SearchData {
  const trips = allTrips();
  const stopsByTrip: SearchData["stopsByTrip"] = {};
  const activitiesByTrip: SearchData["activitiesByTrip"] = {};
  for (const t of trips) {
    stopsByTrip[t.id] = loadStops(t.id);
    activitiesByTrip[t.id] = loadActivities(t.id);
  }
  const scopeTripId = currentScopeTripId();
  const active = activeTrip();
  return {
    trips,
    stopsByTrip,
    activitiesByTrip,
    scopeTripId,
    scopeTripName: active ? disambiguatedTripName(active, trips) : null,
    bookings: loadBookings(),
    expenses: loadJSON<Expense[]>(tripScopedKey(SK.expenses, scopeTripId), []),
    documents: loadJSON<DocumentEntry[]>(SK.documents, []),
  };
}

function normalize(s: string): string {
  return s.trim().toLocaleLowerCase();
}

function matches(needle: string, ...fields: (string | undefined | null)[]): boolean {
  return fields.some((f) => !!f && f.toLocaleLowerCase().includes(needle));
}

function buildResults(data: SearchData, rawQuery: string): SearchResult[] {
  const q = normalize(rawQuery);
  if (!q) return [];
  const results: SearchResult[] = [];

  for (const t of data.trips) {
    const country = COUNTRY_BY_CODE[t.countryCode];
    const cities = (data.stopsByTrip[t.id] ?? []).map((s) => s.city);
    if (matches(q, t.name, country?.nameHe, country?.nameEn, ...cities)) {
      results.push({
        key: `trip-${t.id}`,
        category: "trips",
        title: disambiguatedTripName(t, data.trips),
        subtitle: `${country?.nameHe ?? t.countryCode} · ${t.startDate} – ${t.endDate}`,
        href: `/trips/${t.id}`,
      });
    }
  }

  for (const t of data.trips) {
    const tripName = disambiguatedTripName(t, data.trips);
    for (const s of data.stopsByTrip[t.id] ?? []) {
      if (!matches(q, s.city, s.hotel, ...(s.attractions ?? []), ...(s.restaurants ?? []))) continue;
      results.push({
        key: `stop-${t.id}-${s.id}`,
        category: "places",
        title: s.city,
        subtitle: `תחנה במסלול · ${tripName} · ${s.startDate}${s.hotel ? ` · ${s.hotel}` : ""}`,
        href: `/trips/${t.id}/plan?day=${s.startDate}`,
      });
    }
    const byDate = data.activitiesByTrip[t.id] ?? {};
    for (const date of Object.keys(byDate).sort()) {
      for (const a of byDate[date] ?? []) {
        if (!matches(q, a.title, a.location, a.notes)) continue;
        // מסך פרטי-פעילות (/activities/[id]) קורא רק מהטיול הנוכחי — לטיול
        // אחר מקשרים ליום המתאים בתוכנית של אותו טיול.
        const href = t.id === data.scopeTripId ? `/activities/${a.id}` : `/trips/${t.id}/plan?day=${date}`;
        results.push({
          key: `act-${t.id}-${a.id}`,
          category: "places",
          title: a.title,
          subtitle: [a.location, `${tripName} · ${date}${a.time ? ` ${a.time}` : ""}`].filter(Boolean).join(" · "),
          href,
        });
      }
    }
  }

  for (const b of data.bookings) {
    if (!matches(q, b.title, b.confirmationNumber, b.address, b.flightNumber, CATEGORY_LABEL[b.category])) continue;
    results.push({
      key: `bk-${b.id}`,
      category: "bookings",
      title: b.title,
      subtitle: `${CATEGORY_LABEL[b.category]} · ${b.checkIn}${b.checkOut ? ` – ${b.checkOut}` : ""}${b.status === "cancelled" ? " · בוטלה" : ""}`,
      href: `/bookings/${b.id}`,
    });
  }

  for (const e of data.expenses) {
    if (!matches(q, e.title, e.merchant, e.notes, e.category)) continue;
    results.push({
      key: `exp-${e.id}`,
      category: "expenses",
      title: e.title,
      subtitle: `${formatMoney(e.amount, e.currency)} · ${e.category} · ${e.date}${e.merchant ? ` · ${e.merchant}` : ""}`,
      href: `/wallet/expense/new?edit=${e.id}`,
    });
  }

  for (const d of data.documents) {
    if (!matches(q, d.title, DOCUMENT_KIND_LABEL[d.kind])) continue;
    results.push({
      key: `doc-${d.id}`,
      category: "documents",
      title: d.title,
      subtitle: `${DOCUMENT_KIND_LABEL[d.kind] ?? "מסמך"} · ${d.createdAt}`,
      href: "/documents",
    });
  }

  return results;
}

function addRecentSearch(list: string[], rawQuery: string): string[] {
  const q = rawQuery.trim();
  if (!q) return list;
  const n = normalize(q);
  return [q, ...list.filter((r) => normalize(r) !== n)].slice(0, MAX_RECENT);
}

const linkCardStyle = {
  display: "flex",
  alignItems: "center",
  gap: SPACE.sm,
  background: COLOR.card,
  border: `1px solid ${COLOR.border}`,
  borderRadius: `${RADIUS.card}px`,
  padding: "12px 14px",
  textDecoration: "none",
} as const;

function SectionHeader({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: SPACE.sm }}>
      <h2 style={{ margin: 0, fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{children}</h2>
      {action}
    </div>
  );
}

function SearchContent() {
  const router = useRouter();
  const params = useSearchParams();
  const initialQuery = params.get("q") ?? "";
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<CategoryKey>("all");
  // נטען רק אחרי mount (localStorage) — כדי שה-HTML מהשרת יתאים לרינדור הראשון.
  const [data, setData] = useState<SearchData | null>(null);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setData(loadSearchData());
    const stored = loadJSON<string[]>(SK_RECENT_SEARCHES, []);
    const next = initialQuery.trim() ? addRecentSearch(stored, initialQuery) : stored;
    setRecent(next);
    if (next !== stored) saveJSON(SK_RECENT_SEARCHES, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const results = useMemo(() => (data ? buildResults(data, query) : []), [data, query]);
  const counts = useMemo(() => {
    const c: Record<ResultCategory, number> = { trips: 0, places: 0, bookings: 0, expenses: 0, documents: 0 };
    for (const r of results) c[r.category] += 1;
    return c;
  }, [results]);

  function rememberQuery(q: string) {
    const next = addRecentSearch(recent, q);
    if (next === recent) return;
    setRecent(next);
    saveJSON(SK_RECENT_SEARCHES, next);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    rememberQuery(q);
    router.replace(`/search?q=${encodeURIComponent(q)}`, { scroll: false });
  }

  function clearRecent() {
    setRecent([]);
    saveJSON(SK_RECENT_SEARCHES, []);
  }

  const hasQuery = query.trim().length > 0;
  const visibleGroups = CATEGORIES.filter((c): c is Extract<(typeof CATEGORIES)[number], { key: ResultCategory }> => c.key !== "all" && (category === "all" || category === c.key));
  const totalVisible = category === "all" ? results.length : counts[category];

  return (
    <ScreenShell>
      <PageTitle title="חיפוש" />
      <form role="search" onSubmit={handleSubmit} style={{ display: "flex", alignItems: "center", gap: SPACE.sm, background: COLOR.card, border: `1px solid ${COLOR.border}`, borderRadius: "12px", padding: "10px 14px" }}>
        <SearchIcon />
        <input
          type="search"
          aria-label="חיפוש בתוכן שלך"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="חפש בכל התוכן שלך..."
          enterKeyHint="search"
          style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: COLOR.textPrimary, fontSize: "13px" }}
        />
        {hasQuery ? (
          <button type="button" aria-label="נקה חיפוש" onClick={() => setQuery("")} style={{ background: "transparent", border: "none", padding: 4, cursor: "pointer", display: "flex" }}>
            <CloseIcon size={14} color={COLOR.textSecondary} />
          </button>
        ) : null}
      </form>
      {/* הודעה קבועה לקורא-מסך על מספר התוצאות (אזור חי שתמיד קיים בדף) */}
      <p role="status" className="sr-only">
        {hasQuery && data ? (totalVisible === 0 ? "לא נמצאו תוצאות" : totalVisible === 1 ? "נמצאה תוצאה אחת" : `נמצאו ${totalVisible} תוצאות`) : ""}
      </p>

      <div role="group" aria-label="סינון לפי קטגוריה" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: SPACE.sm }}>
        {CATEGORIES.map((c) => {
          const active = category === c.key;
          const count = c.key === "all" ? results.length : counts[c.key];
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(c.key)}
              style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px", padding: "12px 4px", borderRadius: "14px", background: active ? `${COLOR.primary}22` : COLOR.card, border: `1px solid ${active ? COLOR.primary : COLOR.border}`, cursor: "pointer" }}
            >
              <c.icon color={active ? COLOR.primaryLight : COLOR.textSecondary} />
              <span style={{ fontSize: "11px", fontWeight: 600, color: active ? COLOR.primaryLight : COLOR.textSecondary }}>
                {c.label}
                {hasQuery && data ? ` (${count})` : ""}
              </span>
            </button>
          );
        })}
      </div>

      {data ? (
        <div style={{ fontSize: "11px", color: COLOR.textSecondary, lineHeight: 1.5 }}>
          {data.scopeTripName ? `הזמנות והוצאות נחפשות בטיול הנוכחי בלבד (${data.scopeTripName}). ` : "הזמנות והוצאות נחפשות רק בנתונים שלא משויכים לטיול (אין כרגע טיול פעיל). "}
          טיולים, מקומות ומסמכים — בכל הטיולים.
        </div>
      ) : null}

      {!hasQuery ? (
        <div>
          <SectionHeader
            action={
              recent.length > 0 ? (
                <button type="button" onClick={clearRecent} style={{ background: "transparent", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 600, cursor: "pointer", padding: 4 }}>
                  נקה היסטוריה
                </button>
              ) : null
            }
          >
            חיפושים אחרונים
          </SectionHeader>
          {recent.length === 0 ? (
            <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>עדיין אין חיפושים אחרונים. הקלידו מילה ולחצו Enter כדי לשמור אותה כאן.</Card>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: SPACE.xs }}>
              {recent.map((r) => (
                <li key={r}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery(r);
                      rememberQuery(r);
                    }}
                    style={{ ...linkCardStyle, width: "100%", cursor: "pointer", textAlign: "start" }}
                  >
                    <ClockIcon size={16} />
                    <span style={{ fontSize: "12.5px", color: COLOR.textPrimary }}>{r}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : !data ? null : totalVisible === 0 ? (
        <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>
          לא נמצאו תוצאות עבור &quot;{query.trim()}&quot;{category !== "all" ? ` בקטגוריה ${CATEGORIES.find((c) => c.key === category)?.label}` : ""}.
        </Card>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: SPACE.lg }}>
          {visibleGroups.map((g) => {
            const groupResults = results.filter((r) => r.category === g.key);
            if (groupResults.length === 0) return null;
            const truncated = category === "all" && groupResults.length > PREVIEW_PER_GROUP;
            const shown = truncated ? groupResults.slice(0, PREVIEW_PER_GROUP) : groupResults;
            return (
              <section key={g.key}>
                <SectionHeader
                  action={
                    truncated ? (
                      <button type="button" onClick={() => setCategory(g.key)} style={{ background: "transparent", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 600, cursor: "pointer", padding: 4 }}>
                        הצג את כל {groupResults.length}
                      </button>
                    ) : null
                  }
                >
                  {g.label} · {groupResults.length}
                </SectionHeader>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: SPACE.xs }}>
                  {shown.map((r) => (
                    <li key={r.key}>
                      <Link href={r.href} onClick={() => rememberQuery(query)} style={linkCardStyle}>
                        <g.icon size={18} color={COLOR.primaryLight} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.title}</span>
                          <span style={{ display: "block", fontSize: "11px", color: COLOR.textSecondary, marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.subtitle}</span>
                        </span>
                        <ChevronIcon />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </ScreenShell>
  );
}

export default function SearchScreen() {
  return (
    <Suspense fallback={null}>
      <SearchContent />
    </Suspense>
  );
}
