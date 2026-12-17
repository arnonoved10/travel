import { defineConfig, devices } from "@playwright/test";

/**
 * בדיקות דפדפן מקצה לקצה (npm run e2e). רצות מול גרסת ייצור מקומית
 * (next build + next start) — לא מול שרת הפיתוח, כדי לבדוק בדיוק את מה
 * שעולה לאתר. בלי משתני Supabase המסכים פתוחים מקומית (ר' proxy.ts).
 *
 * שלושה מנועים: כרום בנייד, ספארי (WebKit — המנוע של כל דפדפן באייפון)
 * בנייד, ופיירפוקס במחשב.
 */
const PORT = Number(process.env.E2E_PORT ?? 3400);

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    serviceWorkers: "block",
  },
  projects: [
    { name: "chrome-mobile", use: { ...devices["Pixel 7"] } },
    { name: "safari-iphone", use: { ...devices["iPhone 14"] } },
    { name: "firefox-desktop", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
  },
});
