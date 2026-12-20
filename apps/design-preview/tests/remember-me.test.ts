import { describe, expect, it } from "vitest";
import { ALIVE_COOKIE, REMEMBER_COOKIE, rememberCookieStrings, sessionEndedByRememberChoice } from "../lib/remember-me";

const jar = (c: Record<string, string>) => (name: string) => c[name];

describe("זכור אותי", () => {
  it("בלי בחירה בכלל (משתמש ותיק) — לא מנתקים", () => {
    expect(sessionEndedByRememberChoice(jar({}))).toBe(false);
  });
  it("זכור אותי מסומן — לא מנתקים גם אחרי סגירת הדפדפן", () => {
    expect(sessionEndedByRememberChoice(jar({ [REMEMBER_COOKIE]: "1" }))).toBe(false);
  });
  it("לא מסומן והדפדפן עדיין פתוח — מחובר", () => {
    expect(sessionEndedByRememberChoice(jar({ [REMEMBER_COOKIE]: "0", [ALIVE_COOKIE]: "1" }))).toBe(false);
  });
  it("לא מסומן והדפדפן נסגר (עוגיית הסשן נמחקה) — מנתקים", () => {
    expect(sessionEndedByRememberChoice(jar({ [REMEMBER_COOKIE]: "0" }))).toBe(true);
  });
  it("הבחירה נשמרת לשנה, ועוגיית הדפדפן-הפתוח בלי תוקף", () => {
    const [remember, alive] = rememberCookieStrings(false, true);
    expect(remember).toMatch(/^tm-remember=0; Max-Age=31536000; Path=\/; SameSite=Lax; Secure$/);
    expect(alive).toBe("tm-alive=1; Path=/; SameSite=Lax; Secure");
    expect(alive).not.toMatch(/Max-Age|Expires/);
    expect(rememberCookieStrings(true, false)[0]).toMatch(/^tm-remember=1; .*SameSite=Lax$/);
  });
});
