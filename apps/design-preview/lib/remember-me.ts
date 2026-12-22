/**
 * "זכור אותי" (החלטת בעלים 2026-12-19): הנתונים נשמרים תמיד במכשיר, אבל
 * מי שלא סימן "זכור אותי" צריך להתחבר מחדש אחרי סגירת הדפדפן.
 *
 * המנגנון לא תלוי בפנימיות של Supabase: בזמן ההתחברות נשמרות שתי עוגיות —
 * - tm-remember: "1" או "0", קבועה (שנה), זוכרת את הבחירה.
 * - tm-alive: עוגיית-סשן (בלי תוקף) — הדפדפן מוחק אותה כשהוא נסגר.
 * שומר-הסף (proxy.ts) רואה remember=0 בלי alive ← הסשן הסתיים: מנתק ומפנה
 * להתחברות. זה עובד בכל הלשוניות (לא כמו sessionStorage שהוא ללשונית אחת).
 */

export const REMEMBER_COOKIE = "tm-remember";
export const ALIVE_COOKIE = "tm-alive";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** האם הסשן פג כי המשתמש בחר לא להישאר מחובר והדפדפן נסגר מאז. */
export function sessionEndedByRememberChoice(getCookie: (name: string) => string | undefined): boolean {
  return getCookie(REMEMBER_COOKIE) === "0" && !getCookie(ALIVE_COOKIE);
}

/** מחרוזות document.cookie לבחירה (פונקציה טהורה — לבדיקות). */
export function rememberCookieStrings(remember: boolean, secure: boolean): string[] {
  const attrs = `; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
  return [`${REMEMBER_COOKIE}=${remember ? "1" : "0"}; Max-Age=${ONE_YEAR}${attrs}`, `${ALIVE_COOKIE}=1${attrs}`];
}

/** נקרא במסך ההתחברות לפני הכניסה (כדי שעוגיות ההתחברות ייכתבו לפי הבחירה). */
export function applyRememberChoice(remember: boolean): void {
  if (typeof document === "undefined") return;
  for (const c of rememberCookieStrings(remember, window.location.protocol === "https:")) document.cookie = c;
}

/** האם המשתמש בחר לא להישאר מחובר. */
export function rememberIsOff(getCookie: (name: string) => string | undefined): boolean {
  return getCookie(REMEMBER_COOKIE) === "0";
}

/**
 * עוגיות ההתחברות של Supabase נכתבות תמיד עם תוקף של 400 יום (הספרייה לא
 * מאפשרת לשנות). כש"זכור אותי" לא סומן — מסירים את התוקף, והן הופכות לעוגיות
 * שנמחקות בסגירת הדפדפן. מחיקה (ערך ריק / maxAge 0) לא משתנה.
 */
export function sessionScopedCookieOptions<T extends { maxAge?: number; expires?: Date }>(options: T, rememberOff: boolean, value: string): T {
  if (!rememberOff || value === "" || options.maxAge === 0) return options;
  const rest = { ...options };
  delete rest.maxAge;
  delete rest.expires;
  return rest;
}
