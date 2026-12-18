import { expect, test } from "@playwright/test";
import { seedTrip } from "./helpers";

/** חלון קופץ במקלדת: הפוקוס נכנס לחלון, Tab נשאר בתוכו, Escape סוגר והפוקוס חוזר לכפתור שפתח. */
test("חלון בחירת מטבע נשלט במקלדת", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/wallet/convert");
  const opener = page.locator("main button, button").filter({ hasText: "EUR" }).first();
  await opener.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);

  for (let i = 0; i < 25; i++) await page.keyboard.press("Tab");
  expect(await dialog.evaluate((d) => d.contains(document.activeElement)), "הפוקוס יצא מהחלון").toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

/** חלון בתוך חלון: Escape סוגר רק את הפנימי, והפוקוס חוזר לכפתור שבתוך החלון החיצוני. */
test("חלון בתוך חלון: הפוקוס חוזר לכפתור שבחלון החיצוני", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/route");
  await page.getByRole("button", { name: "עריכת רומא" }).click();
  const outer = page.getByRole("dialog", { name: "עריכת תחנה" });
  await expect(outer).toBeVisible();

  const countryButton = outer.getByTestId("stop-country");
  await countryButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(2);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(outer).toBeVisible();
  await expect(countryButton).toBeFocused();
});

test("רשימת המפה: בחירת פעילות במקלדת בלבד", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/map");
  await page.getByRole("button", { name: "הימים שלי" }).click();
  await page.getByRole("button", { name: "כל הטיול" }).last().click();
  // כפתור הטקסט של שורת פעילות שיש לה מיקום (aria-pressed, בלי aria-disabled=true),
  // לא כפתור הסינון שגם לו יש aria-pressed.
  const row = page.locator('button[aria-pressed]:not([aria-disabled="true"]):not([aria-label="סינון מקומות על המפה"])').first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toHaveAttribute("aria-pressed", "false");
  await expect(row).toHaveAttribute("aria-label", /קולוסיאום|.+, .+/);
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("aria-pressed", "true");
});
