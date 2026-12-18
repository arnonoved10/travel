import type { NextConfig } from "next";

// אין כאן שום workspace dependency (ספקי weather/currency מועתקים מקומית
// ל-lib/providers/, לא מיובאים מ-@travel-app/data-layer) — האפליקציה הזו
// עצמאית לגמרי, לא צריך outputFileTracingRoot שמצביע מחוץ לתיקייה.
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
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
        ],
      },
    ];
  },
};

export default nextConfig;
