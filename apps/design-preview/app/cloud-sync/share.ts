import type { DemoTrip, TripSnapshot } from "../trips-data";
import type { BookingCategory } from "../bookings-data";

/**
 * שיתוף טיול בקישור — תמונת-מצב לקריאה בלבד ב-dp_shared_trips, נקראת
 * לציבור רק דרך הפונקציה get_shared_trip(token) (ר' supabase-setup.sql).
 *
 * הסינון בנוי כרשימת-היתר (בונים אובייקט חדש שדה-שדה), לא כרשימת-חסימה:
 * שדה חדש שיתווסף בעתיד לטיפוסים לא ידלוף לקישור בלי החלטה מפורשת.
 *
 * נכלל: שם/יעד/תאריכים/מספר נוסעים; תחנות (עיר, תאריכים, מלון, תחבורה
 * לתחנה הבאה, אטרקציות/מסעדות שתוכננו); תוכנית יומית (שעה, משך, כותרת,
 * סוג, מקום); סיכום הזמנות (סוג, שם, סטטוס, תאריכים, שעות, מספר טיסה).
 * לא נכלל, ולמה:
 * - ארנק/הוצאות/תקציב/מטבע/כרטיסים (כולל 4 ספרות) — מידע כספי פרטי.
 * - מספרי אישור הזמנה — מאפשרים גישה/שינוי של ההזמנה אצל הספק.
 * - טלפון וכתובת של הזמנה, מחירים, מספר אורחים — פרטי קשר/כסף.
 * - הערות חופשיות (תחנה ופעילות) — המשתמש כתב אותן לעצמו, עלולות להכיל
 *   קודי כניסה, פרטים אישיים וכו'.
 * - קואורדינטות — אין מפה בדף המשותף; מצמצם מידע מיקום.
 * - מסמכים ותמונות — לא חלק מ-TripSnapshot בכלל, ונשארים במכשיר.
 * - הזמנות שבוטלו — לא רלוונטיות לצופה.
 */

export const SHARED_SNAPSHOT_VERSION = 1;

export interface SharedStop {
  city: string;
  countryCode: string;
  startDate: string;
  endDate: string;
  hotel?: string;
  transportToNext?: string;
  attractions?: string[];
  restaurants?: string[];
}
export interface SharedActivity {
  time: string;
  durationLabel: string;
  title: string;
  category: string;
  location: string;
}
export interface SharedBooking {
  category: BookingCategory;
  title: string;
  status: "confirmed" | "pending";
  checkIn: string;
  checkOut?: string;
  pickupTime?: string;
  returnPickupTime?: string;
  isRoundTrip?: boolean;
  departTime?: string;
  flightNumber?: string;
}
export interface SharedTripSnapshot {
  v: number;
  sharedAt: string;
  trip: { name: string; countryCode: string; startDate: string; endDate: string; nights: number; travelers: number };
  stops: SharedStop[];
  activities: Record<string, SharedActivity[]>;
  bookings: SharedBooking[];
}

const BOOKING_CATEGORIES: readonly BookingCategory[] = ["hotel", "flight", "transport", "car", "attraction"];

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function optStr(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}
function strList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const list = v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  return list.length ? list : undefined;
}
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function compact<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

function sanitizeStop(s: unknown): SharedStop | null {
  if (!isRecord(s) || !str(s.city)) return null;
  return compact({
    city: str(s.city),
    countryCode: str(s.countryCode),
    startDate: str(s.startDate),
    endDate: str(s.endDate),
    hotel: optStr(s.hotel),
    transportToNext: optStr(s.transportToNext),
    attractions: strList(s.attractions),
    restaurants: strList(s.restaurants),
  });
}
function sanitizeActivity(a: unknown): SharedActivity | null {
  if (!isRecord(a) || !str(a.title)) return null;
  return { time: str(a.time), durationLabel: str(a.durationLabel), title: str(a.title), category: str(a.category), location: str(a.location) };
}
function sanitizeActivities(v: unknown): Record<string, SharedActivity[]> {
  const out: Record<string, SharedActivity[]> = {};
  if (!isRecord(v)) return out;
  for (const [date, list] of Object.entries(v)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(list)) continue;
    const items = list.map(sanitizeActivity).filter((x): x is SharedActivity => x !== null);
    if (items.length) out[date] = items;
  }
  return out;
}
function sanitizeBooking(b: unknown): SharedBooking | null {
  if (!isRecord(b) || !str(b.title)) return null;
  const category = BOOKING_CATEGORIES.find((c) => c === b.category);
  const status = b.status === "confirmed" || b.status === "pending" ? b.status : null;
  if (!category || !status) return null;
  return compact<SharedBooking>({
    category,
    title: str(b.title),
    status,
    checkIn: str(b.checkIn),
    checkOut: optStr(b.checkOut),
    pickupTime: optStr(b.pickupTime),
    returnPickupTime: optStr(b.returnPickupTime),
    isRoundTrip: b.isRoundTrip === true ? true : undefined,
    departTime: optStr(b.departTime),
    flightNumber: optStr(b.flightNumber),
  });
}

/** אותו סדר-ביקור כמו sortActivities ב-trip-content.ts (order מפורש, אחרת
 * לפי שעה). משוכפל כאן כי trip-content הוא מודול "use client" וקובץ זה נטען
 * גם בדף-השרת /shared. order עצמו לא נשמר בתמונה — סדר-המערך הוא הסדר. */
function visitOrder(list: TripSnapshot["activities"][string]): TripSnapshot["activities"][string] {
  return [...list].sort((a, b) => {
    if (a.order != null && b.order != null) return a.order - b.order;
    if (a.order != null) return -1;
    if (b.order != null) return 1;
    return a.time.localeCompare(b.time);
  });
}

/** תמונת-מצב מסוננת לשיתוף. */
export function buildSharedTripSnapshot(trip: DemoTrip, snapshot: TripSnapshot, now: Date = new Date()): SharedTripSnapshot {
  const orderedActivities = Object.fromEntries(Object.entries(snapshot.activities).map(([date, list]) => [date, Array.isArray(list) ? visitOrder(list) : list]));
  return {
    v: SHARED_SNAPSHOT_VERSION,
    sharedAt: now.toISOString(),
    trip: { name: trip.name, countryCode: trip.countryCode, startDate: trip.startDate, endDate: trip.endDate, nights: trip.nights, travelers: trip.travelers },
    stops: snapshot.stops
      .map(sanitizeStop)
      .filter((s): s is SharedStop => s !== null)
      .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    activities: sanitizeActivities(orderedActivities),
    bookings: snapshot.bookings
      .map(sanitizeBooking)
      .filter((b): b is SharedBooking => b !== null)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
  };
}

/** קריאה הגנתית של תמונת-מצב מהשרת (הבעלים שולט בתוכן) — אותו סינון בדיוק. */
export function parseSharedTripSnapshot(raw: unknown): SharedTripSnapshot | null {
  if (!isRecord(raw) || !isRecord(raw.trip)) return null;
  const t = raw.trip;
  if (!str(t.name)) return null;
  return {
    v: num(raw.v),
    sharedAt: str(raw.sharedAt),
    trip: { name: str(t.name), countryCode: str(t.countryCode), startDate: str(t.startDate), endDate: str(t.endDate), nights: num(t.nights), travelers: num(t.travelers) },
    stops: Array.isArray(raw.stops) ? raw.stops.map(sanitizeStop).filter((s): s is SharedStop => s !== null) : [],
    activities: sanitizeActivities(raw.activities),
    bookings: Array.isArray(raw.bookings) ? raw.bookings.map(sanitizeBooking).filter((b): b is SharedBooking => b !== null) : [],
  };
}

// ============================== טוקן ==============================

export const SHARE_TOKEN_BYTES = 32;
const TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

type RandomFill = (bytes: Uint8Array) => Uint8Array;
const defaultRandom: RandomFill = (bytes) => globalThis.crypto.getRandomValues(bytes);

/** 32 בתים אקראיים קריפטוגרפית → base64url (43 תווים, 256 ביט). */
export function generateShareToken(fill: RandomFill = defaultRandom): string {
  const bytes = fill(new Uint8Array(SHARE_TOKEN_BYTES));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isValidShareToken(token: string): boolean {
  return TOKEN_RE.test(token);
}

export function sharedTripUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/shared/${token}`;
}

// ============================== פעולות ==============================

export interface ShareLink {
  token: string;
  createdAt: string;
}

export interface ShareClient {
  getUserId(): Promise<string | null>;
  /** הקישור הפעיל (לא מבוטל) האחרון של הטיול, אם יש. */
  findActiveLink(tripId: string): Promise<ShareLink | null>;
  insertLink(row: { token: string; tripId: string; snapshot: SharedTripSnapshot }): Promise<void>;
  updateSnapshot(token: string, snapshot: SharedTripSnapshot): Promise<void>;
  /** מוחק את השורה (כולל תמונת-המצב) — לא רק מסמן כמבוטל. */
  revokeLink(token: string): Promise<void>;
  /** מוחק את כל קישורי השיתוף של טיול (במחיקת הטיול). */
  revokeLinksForTrip(tripId: string): Promise<void>;
}

/** תוקף קישור שיתוף: נקבע ביצירה ומתחדש בכל עדכון תוכן (ר' expires_at ב-SQL). */
export const SHARE_LINK_TTL_DAYS = 90;
export function shareLinkExpiry(now: Date = new Date()): string {
  return new Date(now.getTime() + SHARE_LINK_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export type ShareResult = { ok: true; link: ShareLink | null } | { ok: false; message: string };

function fail(err: unknown, prefix: string): ShareResult {
  console.error(prefix, err);
  const detail = err instanceof Error ? err.message : String(err);
  if (detail.includes("dp_quota_exceeded")) {
    return { ok: false, message: "הגעת למספר המרבי של קישורי שיתוף פעילים (50). כדי ליצור קישור חדש, בטל קישור ישן באחד הטיולים." };
  }
  return { ok: false, message: `${prefix} (${detail})` };
}

export async function loadShareLink(client: ShareClient, tripId: string): Promise<ShareResult> {
  try {
    if (!(await client.getUserId())) return { ok: false, message: "כדי לשתף בקישור צריך להתחבר לחשבון." };
    return { ok: true, link: await client.findActiveLink(tripId) };
  } catch (err) {
    return fail(err, "טעינת מצב השיתוף נכשלה");
  }
}

/** יוצר קישור חדש, או מעדכן את התוכן של קישור פעיל קיים (אותה כתובת). */
export async function createOrRefreshShareLink(client: ShareClient, tripId: string, snapshot: SharedTripSnapshot, fill?: RandomFill): Promise<ShareResult> {
  try {
    if (!(await client.getUserId())) return { ok: false, message: "כדי לשתף בקישור צריך להתחבר לחשבון." };
    const existing = await client.findActiveLink(tripId);
    if (existing) {
      await client.updateSnapshot(existing.token, snapshot);
      return { ok: true, link: existing };
    }
    const token = generateShareToken(fill);
    await client.insertLink({ token, tripId, snapshot });
    return { ok: true, link: { token, createdAt: snapshot.sharedAt } };
  } catch (err) {
    return fail(err, "יצירת הקישור נכשלה");
  }
}

/** מחיקת טיול → מחיקת כל קישורי השיתוף שלו בענן. */
export async function revokeTripShareLinks(client: ShareClient, tripId: string): Promise<ShareResult> {
  try {
    if (!(await client.getUserId())) return { ok: false, message: "לא מחובר לחשבון — הקישורים יבוטלו בהתחברות הבאה." };
    await client.revokeLinksForTrip(tripId);
    return { ok: true, link: null };
  } catch (err) {
    return fail(err, "ביטול קישורי השיתוף של הטיול נכשל");
  }
}

export async function revokeShareLink(client: ShareClient, token: string): Promise<ShareResult> {
  try {
    await client.revokeLink(token);
    return { ok: true, link: null };
  } catch (err) {
    return fail(err, "ביטול הקישור נכשל");
  }
}
