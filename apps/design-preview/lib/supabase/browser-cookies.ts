import { parseCookieHeader, serializeCookieHeader, type CookieOptions } from "@supabase/ssr";
import { rememberIsOff, sessionScopedCookieOptions } from "../remember-me";

function readCookie(name: string): string | undefined {
  return parseCookieHeader(document.cookie ?? "").find((c) => c.name === name)?.value;
}

/** קריאה/כתיבה של עוגיות ההתחברות בדפדפן, עם כיבוד "זכור אותי" (ר' remember-me.ts). */
export const browserCookieMethods = {
  getAll() {
    return parseCookieHeader(document.cookie ?? "").map((c) => ({ name: c.name, value: c.value ?? "" }));
  },
  setAll(list: { name: string; value: string; options: CookieOptions }[]) {
    const off = rememberIsOff(readCookie);
    for (const { name, value, options } of list) {
      document.cookie = serializeCookieHeader(name, value, sessionScopedCookieOptions(options, off, value));
    }
  },
};
