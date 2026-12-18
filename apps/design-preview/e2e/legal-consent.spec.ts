import { expect, test } from "@playwright/test";

/** הסכמה פעילה בהרשמה, והצהרת הנגישות זמינה גם בלי התחברות. */
test("הרשמה בלי סימון תיבת התנאים נעצרת עם הודעה", async ({ page }) => {
  await page.goto("/register");
  // בספארי מילוי לפני שהדף "התעורר" (hydration) מתאפס — ממתינים לטעינה מלאה.
  await page.waitForLoadState("networkidle");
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
