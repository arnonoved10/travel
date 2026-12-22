import type { NextConfig } from "next";

// אין כאן שום workspace dependency (ספקי weather/currency מועתקים מקומית
// ל-lib/providers/, לא מיובאים מ-@travel-app/data-layer) — האפליקציה הזו
// עצמאית לגמרי, לא צריך outputFileTracingRoot שמצביע מחוץ לתיקייה.

/**
 * Content-Security-Policy — במצב אכיפה (מ-2026-12-22; ממצא M5 ב-security.md).
 * לפני כן רץ במצב דיווח בלבד, וכל בדיקות הדפדפן (3 דפדפנים, כל המסכים) עברו
 * בלי הפרות. דיווחי הפרה ממשיכים להגיע ל-/api/csp-report.
 * רשימת המקורות המלאה והנימוק לכל אחד: docs/review-2026-12/csp-plan.md.
 *
 * בלי nonce: nonce מחייב רינדור דינמי של כל הדפים (ר' המדריך של Next ב-
 * node_modules/next/dist/docs/app/guides/content-security-policy.md), לכן
 * הכותרת סטטית כאן ב-next.config ולא ב-proxy.ts.
 */
const SUPABASE_FALLBACK_ORIGIN = "https://*.supabase.co";

/** origin של Supabase מתוך NEXT_PUBLIC_SUPABASE_URL; כתובת חסרה/לא תקינה —
 * כל פרויקטי supabase.co (רחב יותר, אבל לא שובר את ההתחברות). */
export function supabaseOrigin(rawUrl: string | undefined): string {
  if (!rawUrl) return SUPABASE_FALLBACK_ORIGIN;
  try {
    const { protocol, origin } = new URL(rawUrl);
    return protocol === "https:" || protocol === "http:" ? origin : SUPABASE_FALLBACK_ORIGIN;
  } catch {
    return SUPABASE_FALLBACK_ORIGIN;
  }
}

export function buildContentSecurityPolicy({ supabaseUrl, isDev, upgradeInsecure = false }: { supabaseUrl: string | undefined; isDev: boolean; upgradeInsecure?: boolean }): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-inline': הסקריפטים המוטמעים של App Router (self.__next_f) בלי nonce.
    // תוסף ה-RTL של MapLibre מוגש מהאתר עצמו (/vendor/, ר' L2) — מכוסה ב-'self'.
    // 'unsafe-eval' רק בפיתוח (React משתמש ב-eval לשחזור מחסניות שגיאה).
    // 'wasm-unsafe-eval': תוסף ה-RTL של המפה מריץ WebAssembly (מאפשר רק wasm, לא eval).
    "script-src": ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", ...(isDev ? ["'unsafe-eval'"] : [])],
    // סגנונות inline (style={{}}) בכל המסכים + תגיות <style> של Next.
    "style-src": ["'self'", "'unsafe-inline'"],
    // data: — תמונות קבלות/מסמכים/פרופיל נשמרות כ-data URL; blob: — תמונות
    // ש-MapLibre מפענח; wikimedia — תמונות רכבים במסך הבית (commons מפנה ל-upload).
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://tiles.openfreemap.org",
      "https://commons.wikimedia.org",
      "https://upload.wikimedia.org",
      // commons מפנה לפעמים לשרת התמונות הממוזערות (thumb) ולא ל-upload.
      "https://thumb.wikimedia.org",
    ],
    // next/font/google מארח את Assistant מקומית תחת /_next/static.
    "font-src": ["'self'"],
    // Supabase (auth + נתונים), סגנון/אריחים/גופנים/sprites של OpenFreeMap. כל
    // השאר (Open-Meteo, Nominatim, Overpass, בנק ישראל, Frankfurter, Anthropic)
    // נקרא מהשרת בלבד דרך Server Actions / route handlers — לא מהדפדפן.
    "connect-src": ["'self'", supabaseOrigin(supabaseUrl), "https://tiles.openfreemap.org"],
    // 'self' — ה-service worker (/sw.js); blob: — ה-worker של MapLibre.
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    // Server Actions נשלחים ב-POST לאותו מקור.
    "form-action": ["'self'"],
    // לאן הדפדפן שולח דיווחי הפרה (report-uri לדפדפנים ישנים, report-to לחדשים).
    "report-uri": ["/api/csp-report"],
    "report-to": ["csp-endpoint"],
    // אסור להטמיע את האתר בתוך מסגרת של אתר אחר (הגנה מ-clickjacking), בנוסף
    // ל-X-Frame-Options: DENY לדפדפנים ישנים.
    "frame-ancestors": ["'none'"],
    // באתר החי בלבד (תמיד https): בקשה שנשכחה ב-http משודרגת ל-https. לא
    // בבדיקות המקומיות, שרצות ב-http://localhost.
    ...(upgradeInsecure ? { "upgrade-insecure-requests": [] } : {}),
  };
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // בלי כותרת X-Powered-By: Next.js — לא מפרסמים את הטכנולוגיה (ר' security.md, I2).
  poweredByHeader: false,
  serverExternalPackages: ["tesseract.js"],
  supportsImmutableAssets: false,
  // בדיקת הטיפוסים פעילה ב-build: שגיאת TypeScript עוצרת את הפריסה במקום
  // להגיע בשקט לאתר החי (tsc --noEmit נקי נכון ל-2026-12-17).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Reporting-Endpoints", value: 'csp-endpoint="/api/csp-report"' },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
          {
            // אכיפה: הדפדפן חוסם כל מקור שלא ברשימה (ומדווח עליו).
            key: "Content-Security-Policy",
            value: buildContentSecurityPolicy({
              supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
              isDev: process.env.NODE_ENV === "development",
              upgradeInsecure: Boolean(process.env.VERCEL),
            }),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
