import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { csvSafeText, SAFE_RECEIPT_DATA_URL } from "../app/wallet-data";
import { sessionScopedCookieOptions } from "../lib/remember-me";

describe("ייצוא לגיליון: הגנה מהזרקת נוסחאות", () => {
  it("טקסט שמתחיל בתו של נוסחה מקבל גרש", () => {
    expect(csvSafeText("=HYPERLINK(\"http://x\")")).toBe("'=HYPERLINK(\"http://x\")");
    expect(csvSafeText("+972")).toBe("'+972");
    expect(csvSafeText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvSafeText("-cmd")).toBe("'-cmd");
  });
  it("מספרים וטקסט רגיל לא משתנים", () => {
    expect(csvSafeText("-12.5")).toBe("-12.5");
    expect(csvSafeText("120")).toBe("120");
    expect(csvSafeText("מסעדה")).toBe("מסעדה");
  });
});

describe("שחזור גיבוי: קבלות רק מתוך הקובץ", () => {
  it("מקבל תמונה ו-PDF מוטמעים, דוחה כתובת רשת", () => {
    expect(SAFE_RECEIPT_DATA_URL.test("data:image/jpeg;base64,AAAA")).toBe(true);
    expect(SAFE_RECEIPT_DATA_URL.test("data:application/pdf;base64,AAAA")).toBe(true);
    expect(SAFE_RECEIPT_DATA_URL.test("https://evil.example/pixel.png")).toBe(false);
    expect(SAFE_RECEIPT_DATA_URL.test("data:text/html;base64,AAAA")).toBe(false);
  });
});

describe("זכור אותי: עוגיות ההתחברות", () => {
  const opts = { path: "/", sameSite: "lax" as const, maxAge: 400 * 86400 };
  it("כשלא סומן — בלי תוקף (נמחקות בסגירת הדפדפן)", () => {
    const o = sessionScopedCookieOptions(opts, true, "token");
    expect(o.maxAge).toBeUndefined();
    expect(o.path).toBe("/");
  });
  it("כשסומן — ללא שינוי", () => {
    expect(sessionScopedCookieOptions(opts, false, "token").maxAge).toBe(400 * 86400);
  });
  it("מחיקת עוגייה נשארת מחיקה", () => {
    expect(sessionScopedCookieOptions({ ...opts, maxAge: 0 }, true, "").maxAge).toBe(0);
  });
});

describe("קובץ ההגדרה של מסד הנתונים", () => {
  const sql = readFileSync("supabase-setup.sql", "utf8");
  it("מחיקת חשבון דורשת כניסה טרייה בסיסמה", () => {
    const fn = sql.slice(sql.indexOf("create or replace function public.dp_delete_my_account()"));
    expect(fn).toMatch(/'amr'/);
    expect(fn).toMatch(/- 600/);
    expect(fn).toMatch(/reauthentication required/);
  });
  it("מכסת הזיהוי החכם: אין גישה ישירה לטבלה, ותקרות קבועות בשרת", () => {
    expect(sql).toMatch(/revoke all on public\.dp_ai_usage from public, anon, authenticated;/);
    expect(sql).toMatch(/least\(p_user_limit, 50\)/);
    expect(sql).toMatch(/least\(p_global_limit, 2000\)/);
    expect(sql).toMatch(/revoke all on function public\.dp_ai_quota_take\(integer, integer\) from public, anon;/);
  });
  it("מכסת הגיבוי נועלת למשתמש", () => {
    expect(sql).toMatch(/dp_user_kv_quota:' \|\| new\.user_id/);
  });
});

describe("ניקוי יומי במסד הנתונים", () => {
  const sql = readFileSync(new URL("../supabase-setup.sql", import.meta.url), "utf8");
  it("מוחק קישורי שיתוף שבוטלו או שפג תוקפם", () => {
    expect(sql).toMatch(/function public\.dp_daily_cleanup\(\)[\s\S]*delete from public\.dp_shared_trips where revoked or expires_at <= now\(\)/);
  });
  it("לא ניתן להפעלה ממשתמשים — רק מהמשימה המתוזמנת", () => {
    expect(sql).toContain("revoke all on function public.dp_daily_cleanup() from public, anon, authenticated;");
    expect(sql).not.toMatch(/grant execute on function public\.dp_daily_cleanup/);
    expect(sql).toContain("cron.schedule('dp-daily-cleanup'");
  });
});
