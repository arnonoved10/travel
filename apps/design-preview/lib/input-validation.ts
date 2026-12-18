/**
 * בדיקת קלט לפעולות השרת. הטיפוסים של TypeScript (`lat: number` וכו')
 * קיימים רק בזמן קומפילציה — פעולת שרת מקבלת בפועל כל מה שהלקוח שולח.
 * לכן כל ערך שמגיע לשאילתה חיצונית (Overpass, Nominatim, Claude) עובר כאן
 * קודם. ר' docs/review-2026-12/security.md, M2/M3.
 *
 * קובץ טהור (בלי Next/Supabase) — נבדק ב-tests/input-validation.test.ts.
 */

export function isValidLat(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLng(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

/**
 * מספר קואורדינטה בפורמט עשרוני קבוע (בלי "1e-7"), לשילוב בטקסט שאילתה.
 * נקרא רק אחרי isValidLat/isValidLng — כך שהתוצאה תמיד ספרות, נקודה ומינוס.
 */
export function formatCoord(value: number): string {
  return value.toFixed(6);
}

export const MAX_RADIUS_MULTIPLIER = 4;

/** מכפיל רדיוס לחיפוש Overpass: מספר סופי בין 1 ל-4; כל דבר אחר → 1. */
export function clampRadiusMultiplier(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(MAX_RADIUS_MULTIPLIER, Math.max(1, value));
}

/**
 * מסנן רשימת קטגוריות מול רשימת היתר, בלי כפילויות ועד `max` פריטים.
 * קלט שאינו מערך → מערך ריק.
 */
export function filterAllowed<T extends string>(input: unknown, allowed: readonly T[], max: number): T[] {
  if (!Array.isArray(input)) return [];
  const out: T[] = [];
  for (const item of input) {
    if (typeof item !== "string" || !(allowed as readonly string[]).includes(item)) continue;
    if (out.includes(item as T)) continue;
    out.push(item as T);
    if (out.length >= max) break;
  }
  return out;
}

export const MAX_GEOCODE_QUERY_LENGTH = 200;

/** מחרוזת חופשית: מקוצצת ברווחים; ריקה / לא מחרוזת / ארוכה מ-max → null. */
export function boundedString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

/** קוד מדינה ISO 3166-1 alpha-2 (שתי אותיות לטיניות). אחרת → null (מתעלמים ממנו). */
export function normalizeCountryCode(value: unknown): string | null {
  if (typeof value !== "string" || !/^[A-Za-z]{2}$/.test(value)) return null;
  return value;
}

// ============================== OCR ==============================

export const OCR_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type OcrMimeType = (typeof OCR_ALLOWED_MIME_TYPES)[number];

/** ~8MB של קובץ מקורי (base64 מנפח בכשליש). */
export const MAX_OCR_BASE64_LENGTH = Math.ceil((8 * 1024 * 1024 * 4) / 3);
/** PDF נשלח ל-Claude שמחייב לפי עמוד — קבלה היא עמוד או שניים. */
export const MAX_OCR_PDF_PAGES = 2;

export function isAllowedOcrMimeType(value: unknown): value is OcrMimeType {
  return typeof value === "string" && (OCR_ALLOWED_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * ספירת עמודים ב-PDF בלי ספרייה: סופרים אובייקטים מסוג `/Type /Page`
 * (לא `/Pages`), ובנוסף לוקחים את ה-`/Count` הגבוה ביותר של עץ העמודים.
 * מחזיר null כשאי אפשר לקבוע (למשל כשהאובייקטים דחוסים ב-object stream) —
 * הקורא צריך להתייחס לזה כ"לא ידוע" ולסרב, לא לנחש.
 */
export function countPdfPages(pdfBytes: Uint8Array): number | null {
  // latin1: כל בית → תו אחד, בלי לשבור על בתים בינאריים.
  const text = Buffer.from(pdfBytes).toString("latin1");
  if (!text.startsWith("%PDF-")) return null;
  const pageObjects = text.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  let maxCount = 0;
  for (const m of text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)) {
    const n = Number(m[1] ?? m[2]);
    if (Number.isFinite(n) && n > maxCount) maxCount = n;
  }
  const pages = Math.max(pageObjects, maxCount);
  return pages > 0 ? pages : null;
}

export type OcrInputCheck = { ok: true; mimeType: OcrMimeType } | { ok: false; error: string };

/** כל הבדיקות על קלט OCR לפני שהוא יוצא לספק (סוג, גודל, מספר עמודים ב-PDF). */
export function checkOcrInput(imageBase64: unknown, mimeType: unknown): OcrInputCheck {
  if (typeof imageBase64 !== "string" || imageBase64.length === 0) return { ok: false, error: "לא התקבל קובץ לסריקה" };
  if (!isAllowedOcrMimeType(mimeType)) return { ok: false, error: "סוג הקובץ לא נתמך. אפשר לסרוק JPG, PNG, WEBP או PDF." };
  if (imageBase64.length > MAX_OCR_BASE64_LENGTH) return { ok: false, error: "הקובץ גדול מדי לסריקה (עד 8MB)" };
  if (mimeType === "application/pdf") {
    const pages = countPdfPages(Buffer.from(imageBase64, "base64"));
    if (pages === null) return { ok: false, error: "לא ניתן לקרוא את קובץ ה-PDF. צלמו את הקבלה והעלו אותה כתמונה." };
    if (pages > MAX_OCR_PDF_PAGES) return { ok: false, error: `קובץ ה-PDF ארוך מדי (עד ${MAX_OCR_PDF_PAGES} עמודים). העלו רק את עמוד הקבלה.` };
  }
  return { ok: true, mimeType };
}
