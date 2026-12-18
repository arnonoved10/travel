import { expect, test } from "@playwright/test";
import { seedTrip } from "./helpers";

/**
 * הסכמה לזיהוי-קבלות חכם (סקירת אבטחה M4): כבוי כברירת-מחדל, נשמר
 * בהגדרות כשמפעילים, וטופס ההוצאה מציג באיזה מצב הקבלה תזוהה.
 */
test("זיהוי חכם של קבלות כבוי כברירת מחדל ונשמר כשמפעילים", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/wallet/expense/new");
  await expect(page.getByText("זיהוי בסיסי — אפשר להפעיל זיהוי חכם")).toBeVisible();

  await page.goto("/settings");
  const off = page.getByRole("button", { name: "כבוי (בסיסי)" });
  await expect(off).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "מופעל" }).click();
  await expect(page.getByRole("button", { name: "מופעל" })).toHaveAttribute("aria-pressed", "true");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("design-preview-settings-v1") ?? "{}").aiReceiptScan);
  expect(saved).toBe(true);

  await page.goto("/wallet/expense/new");
  await expect(page.getByText("זיהוי חכם מופעל (Anthropic).")).toBeVisible();
});
