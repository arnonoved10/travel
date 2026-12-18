/**
 * יעד בטוח להפניה אחרי התחברות (`?next=`). מותר רק נתיב פנימי באותו אתר;
 * כל דבר אחר → "/". ר' docs/review-2026-12/security.md, L1.
 *
 * למה לא מספיק לבדוק "מתחיל ב-/ ולא ב-//": `searchParams.get` מפענח
 * `%09` לתו טאב, והדפדפן (לפי תקן ה-URL של WHATWG) מסיר טאב ושורה חדשה —
 * כך ש-"/<TAB>/evil.com" הופך ל-"//evil.com", כלומר לכתובת חיצונית.
 */

// תווי בקרה (כולל טאב/שורה חדשה/DEL) וכל סוג רווח.
const UNSAFE_CHARS = /[\u0000-\u001f\u007f\s]/;

function hasUnsafeShape(path: string): boolean {
  return !path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || UNSAFE_CHARS.test(path);
}

export function safeInternalPath(next: unknown): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 2000) return "/";
  if (hasUnsafeShape(next)) return "/";

  // בדיקה גם אחרי פענוח נוסף — קידוד כפול (%2509) לא יעבור בדרך עקיפה.
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return "/";
  }
  if (hasUnsafeShape(decoded)) return "/";

  // רשת ביטחון אחרונה: פירוש כ-URL מול מקור קבוע, ודרישה שהמקור לא השתנה.
  const base = "https://internal.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return "/";
  }
  if (url.origin !== base) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
