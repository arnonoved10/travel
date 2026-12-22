import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

/** הסכמה פעילה בהרשמה, והצהרת הנגישות זמינה גם בלי התחברות. */
test("הרשמה בלי סימון תיבת התנאים נעצרת עם הודעה", async ({ page }) => {
  await page.goto("/register");
  // בספארי מילוי לפני שהדף "התעורר" (hydration) מתאפס — ממתינים שיתעורר.
  await waitForHydration(page);
  await page.getByRole("textbox", { name: "אימייל" }).fill("test@example.com");
  await page.getByRole("textbox", { name: "סיסמה (6 תווים לפחות)", exact: true }).fill("abcdef1");
  await page.getByRole("textbox", { name: "אימות סיסמה", exact: true }).fill("abcdef1");
  const box = page.getByRole("checkbox", { name: /קראתי ואני מאשר/ });
  await expect(box).not.toBeChecked();
  await page.getByRole("button", { name: "הרשמה" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "יש לאשר את תנאי השימוש" })).toBeVisible();
  await expect(page).toHaveURL(/\/register/);
});

test("הצהרת הנגישות נפתחת מקישור במסך ההתחברות", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("navigation", { name: "מסמכים" }).getByRole("link", { name: "הצהרת נגישות" }).click();
  await expect(page).toHaveURL(/\/accessibility$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("הצהרת נגישות");
});

/** מסך הכניסה: "זכור אותי" מסומן כברירת מחדל, וקישור "שכחתי סיסמה" מוביל למסך השליחה. */
test("מסך הכניסה: זכור אותי ושכחתי סיסמה", async ({ page }) => {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("checkbox", { name: "זכור אותי במכשיר הזה" })).toBeChecked();
  await page.getByRole("link", { name: "שכחתי סיסמה" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByRole("heading", { name: "שכחתי סיסמה" })).toBeVisible();
  await expect(page.getByRole("button", { name: "שליחת קישור" })).toBeVisible();
});

/** קישור איפוס שפג תוקף מציג הודעה ברורה והצעה לשלוח קישור חדש. */
test("קישור איפוס סיסמה שפג תוקף", async ({ page }) => {
  await page.goto("/reset-password#error=access_denied&error_code=otp_expired");
  await expect(page.getByRole("alert").filter({ hasText: "פג תוקף" })).toBeVisible();
  await expect(page.getByRole("link", { name: "שליחת קישור חדש" })).toHaveAttribute("href", "/forgot-password");
});

/** בלי חיבור לשירות החשבונות: הודעה ידידותית בעברית, לא הודעה טכנית למפתחים. */
test("כניסה בלי חיבור לשירות: הודעה ידידותית", async ({ page }) => {
  await page.goto("/login");
  await waitForHydration(page);
  await page.getByRole("textbox", { name: "אימייל" }).fill("a@example.com");
  await page.getByRole("textbox", { name: "סיסמה", exact: true }).fill("123456");
  await page.getByRole("button", { name: "התחברות" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "אינה זמינה" });
  await expect(alert).toBeVisible();
  await expect(page.getByText(/NEXT_PUBLIC/)).toHaveCount(0);
});
