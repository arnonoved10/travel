import { expect, type Page } from "@playwright/test";
import fixture from "./fixtures/italy-trip.json";

/**
 * נתוני הבדיקה: טיול לאיטליה אמיתי שנבנה דרך הממשק (הזמנות, כרטיס, הוצאות,
 * פיקדון, שותף). כל התאריכים בקובץ מוזזים כך שהטיול תמיד "מתרחש עכשיו" —
 * אחרת הבדיקות היו נשברות מעצמן כשהתאריכים עוברים (טיול שהסתיים עובר
 * אוטומטית להיסטוריה).
 */
export const ids = fixture.ids;

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shiftDates(value: string, days: number): string {
  if (days === 0) return value;
  return value.replace(/\b(\d{4})-(\d{2})-(\d{2})/g, (_m, y: string, mo: string, d: string) => {
    const t = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    t.setUTCDate(t.getUTCDate() + days);
    return t.toISOString().slice(0, 10);
  });
}

export function shiftedStorage(): Record<string, string> {
  const days = Math.round((Date.parse(todayISO()) - Date.parse(fixture.baseDate)) / 86_400_000);
  return Object.fromEntries(Object.entries(fixture.localStorage).map(([k, v]) => [k, shiftDates(v, days)]));
}

/** זורע את נתוני הטיול לפני שהדף הראשון נטען. */
export async function seedTrip(page: Page): Promise<void> {
  const data = shiftedStorage();
  await page.addInitScript((entries: Record<string, string>) => {
    if (sessionStorage.getItem("__e2e_seeded")) return;
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    sessionStorage.setItem("__e2e_seeded", "1");
  }, data);
}

/**
 * ממתין עד ש-React "התעורר" על השדה (hydration). בספארי, הקלדה לפני כן
 * מתאפסת כשהדף מתעורר — והטופס נשלח עם שדה ריק. networkidle לבדו לא מספיק
 * כשהמחשב עמוס. React מצמיד לכל אלמנט שהוא מנהל מאפיין שמתחיל ב-__react.
 */
export async function waitForHydration(page: Page, selector = "main input, main button"): Promise<void> {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel);
      return !!el && Object.keys(el).some((k) => k.startsWith("__react"));
    },
    selector,
    { timeout: 20_000 },
  );
}

/** אוסף שגיאות JavaScript בדף — כל בדיקה מוודאת בסוף שאין. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  // "due to access control checks" — הודעת Safari (WebKit) על בקשות טעינה-מראש
  // שבוטלו כשעוברים מסך; לא תקלה באפליקציה.
  const NOISE = /Failed to load resource|Service Worker|due to access control checks/i;
  page.on("pageerror", (e) => {
    if (!NOISE.test(e.message)) errors.push(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) errors.push(m.text());
  });
  return errors;
}

export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw, "הדף גולש הצידה").toBeLessThanOrEqual(iw);
}

export function readStorage(page: Page, keyPrefix: string): Promise<unknown> {
  return page.evaluate((prefix) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith(prefix));
    return key ? JSON.parse(localStorage.getItem(key) ?? "null") : null;
  }, keyPrefix);
}
