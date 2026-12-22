import { describe, expect, it } from "vitest";
import nextConfig, { buildContentSecurityPolicy, supabaseOrigin } from "../next.config";

/** ממיר את מחרוזת ה-CSP למפה של הנחיה → מקורות. */
function parse(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) map.set(name, sources);
  }
  return map;
}

const SUPABASE = "https://abcdefghijklmnop.supabase.co";

describe("Content-Security-Policy (אכיפה)", () => {
  it("נשלחת ככותרת אוכפת — לא במצב דיווח בלבד", async () => {
    const rules = await nextConfig.headers!();
    const keys = rules.flatMap((rule) => rule.headers.map((h) => h.key));
    expect(keys).toContain("Content-Security-Policy");
    expect(keys).not.toContain("Content-Security-Policy-Report-Only");
  });

  it("שדרוג ל-https רק באתר החי", () => {
    expect(parse(buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: false, upgradeInsecure: true })).has("upgrade-insecure-requests")).toBe(true);
    expect(parse(buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: false })).has("upgrade-insecure-requests")).toBe(false);
  });

  it("כוללת את הנחיות ההגנה העיקריות", () => {
    const csp = parse(buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: false }));
    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("form-action")).toEqual(["'self'"]);
  });

  it("לא שוברת את ה-service worker ואת ה-worker של MapLibre", () => {
    const csp = parse(buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: false }));
    expect(csp.get("worker-src")).toEqual(expect.arrayContaining(["'self'", "blob:"]));
    expect(csp.get("img-src")).toEqual(expect.arrayContaining(["blob:", "data:", "https://tiles.openfreemap.org"]));
    expect(csp.get("connect-src")).toEqual(expect.arrayContaining(["'self'", "https://tiles.openfreemap.org"]));
    expect(csp.get("script-src")).not.toContain("https://unpkg.com");
    // תוסף ה-RTL של המפה מריץ WebAssembly.
    expect(csp.get("script-src")).toContain("'wasm-unsafe-eval'");
    expect(csp.get("connect-src")).not.toContain("https://unpkg.com");
  });

  it("מאפשרת את Supabase לפי המקור המדויק מתוך משתנה הסביבה", () => {
    const csp = parse(buildContentSecurityPolicy({ supabaseUrl: `${SUPABASE}/rest/v1`, isDev: false }));
    expect(csp.get("connect-src")).toContain(SUPABASE);
    expect(csp.get("connect-src")).not.toContain("https://*.supabase.co");
  });

  it("'unsafe-eval' רק בפיתוח", () => {
    expect(parse(buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: false })).get("script-src")).not.toContain("'unsafe-eval'");
    expect(parse(buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: true })).get("script-src")).toContain("'unsafe-eval'");
  });

  it("כתובת Supabase חסרה או לא תקינה — נופלת ל-*.supabase.co ולא ל-*", () => {
    expect(supabaseOrigin(undefined)).toBe("https://*.supabase.co");
    expect(supabaseOrigin("not a url")).toBe("https://*.supabase.co");
    expect(supabaseOrigin("javascript:alert(1)")).toBe("https://*.supabase.co");
    expect(supabaseOrigin(SUPABASE)).toBe(SUPABASE);
  });

  it("בלי תווים שאסורים בערך כותרת HTTP", () => {
    const value = buildContentSecurityPolicy({ supabaseUrl: SUPABASE, isDev: false });
    expect(value).not.toMatch(/[\r\n]/);
    expect(value).not.toMatch(/\s{2,}/);
  });
});
