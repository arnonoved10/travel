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
