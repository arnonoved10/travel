import { getSupabasePublishableKey, getSupabaseUrl, readSupabasePublishableKey, readSupabaseUrl } from "./env";
import { browserCookieMethods } from "./browser-cookies";


let loadingClient: Promise<ReturnType<typeof import("@supabase/ssr").createBrowserClient>> | null = null;
/**
 * כמו createSupabaseBrowserClient, אבל טוען את ספריית Supabase רק כשצריך
 * (ייבוא דינמי) — כדי שהיא (~65KB) לא תהיה חלק מהקוד שכל מסך טוען מראש.
 * לשימוש ברכיבים שמופיעים בכל דף (פריסה, זיהוי משתמש, סנכרון).
 */
export function loadSupabaseBrowserClient() {
  // בלי משתני סביבה — לא טוענים את הספרייה בכלל.
  if (!readSupabaseUrl() || !readSupabasePublishableKey()) return Promise.reject(new Error("Supabase is not configured"));
  loadingClient ??= import("@supabase/ssr").then(({ createBrowserClient: create }) => create(getSupabaseUrl(), getSupabasePublishableKey(), { cookies: browserCookieMethods }));
  // כישלון (למשל משתני סביבה חסרים) לא נשמר — ניסיון הבא ינסה שוב.
  loadingClient.catch(() => {
    loadingClient = null;
  });
  return loadingClient;
}
