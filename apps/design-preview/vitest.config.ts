import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// כל קובץ-בדיקה רץ פעמיים — פעם באזור-זמן ישראל ופעם בניו-יורק — כדי לתפוס
// באגי-תאריכים שתלויים באזור-הזמן של המכשיר (UTC מול מקומי, מעבר שעון-קיץ).
// ה-TZ נקבע לפני טעינת המודולים דרך env של הפרויקט; tests/setup-tz.ts מוודא
// שהוא אכן נכנס לתוקף.
// אותו קיצור-נתיב כמו ב-tsconfig ("@/..." = שורש האפליקציה).
const alias = { "@": fileURLToPath(new URL(".", import.meta.url)) };

const shared = {
  environment: "node" as const,
  include: ["tests/**/*.test.ts"],
  exclude: ["node_modules", ".next"],
  setupFiles: ["tests/setup-tz.ts"],
  pool: "forks" as const,
};

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { ...shared, name: "tz-jerusalem", env: { TZ: "Asia/Jerusalem" } } },
      { resolve: { alias }, test: { ...shared, name: "tz-new-york", env: { TZ: "America/New_York" } } },
    ],
  },
});
