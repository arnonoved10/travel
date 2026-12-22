import { expect, test } from "@playwright/test";
import { seedTrip, waitForHydration } from "./helpers";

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

/** פתיחת טיול מרשימת הטיולים במקלדת בלבד (שורה לחיצה: Tab + Enter). */
test("רשימת הטיולים: פתיחת טיול במקלדת", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/trips");
  await page.waitForLoadState("networkidle");
  const row = page.locator("main [role=button]").first();
  await row.focus();
  await expect(row).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/trips\/[^/]+$/);
});

/** היסטוריית ההוצאות: בחירה מרובה במקלדת, ומצב הבחירה מוכרז (aria-pressed). */
test("היסטוריית הוצאות: בחירה במקלדת עם מצב לחוץ", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/wallet/history");
  await page.waitForLoadState("networkidle");
  const row = page.locator("main [role=button][aria-pressed]").first();
  await expect(row).toHaveAttribute("aria-pressed", "false");
  await row.focus();
  await page.keyboard.press(" ");
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/סה"כ נבחר \(1\)/)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("aria-pressed", "false");
});

/** החיפוש מכריז על מספר התוצאות באזור סטטוס קבוע. */
test("חיפוש: הודעת סטטוס על מספר התוצאות", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/search");
  await page.waitForLoadState("networkidle");
  await page.getByRole("searchbox", { name: "חיפוש בתוכן שלך" }).fill("רומא");
  await expect(page.locator("p[role=status]")).toHaveText(/נמצא|לא נמצאו/);
  await page.getByRole("searchbox", { name: "חיפוש בתוכן שלך" }).fill("zzqqxx-אין-כזה");
  await expect(page.locator("p[role=status]")).toHaveText("לא נמצאו תוצאות");
});

/** מסך "עוד": השורות הן קישורים אמיתיים. */
test("מסך עוד: שורות הניווט הן קישורים", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/more");
  const link = page.getByRole("link", { name: /ניהול מטבעות/ });
  await expect(link).toHaveAttribute("href", "/currencies");
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/currencies$/);
});

/** צ'קליסט אריזה: Enter בשדה "פריט חדש" מוסיף את הפריט. */
test("אריזה: Enter מוסיף פריט", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/packing");
  await waitForHydration(page);
  const input = page.getByRole("textbox", { name: "פריט חדש" });
  await input.fill("מטען נייד לבדיקה");
  await input.press("Enter");
  await expect(page.getByText("מטען נייד לבדיקה")).toBeVisible();
  await expect(input).toHaveValue("");
});
