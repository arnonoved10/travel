import { expect, test } from "@playwright/test";
import { collectErrors, readStorage, seedTrip } from "./helpers";

/** תהליכים אמיתיים מקצה לקצה — מה שמשתמש עושה בפועל. */

test("הוספת הוצאה: נשמרת, מופיעה בהיסטוריה, ומחיקה עם ביטול/אישור", async ({ page }) => {
  await seedTrip(page);
  const errors = collectErrors(page);
  const title = `בדיקה ${Date.now()}`;

  await page.goto("/wallet/expense/new");
  await page.getByLabel("סכום", { exact: true }).fill("42,50");
  await page.getByLabel("שם ההוצאה").fill(title);
  await page.getByRole("button", { name: "שמור הוצאה" }).click();
  await expect(page).toHaveURL(/\/wallet$/);

  const expenses = (await readStorage(page, "design-preview-wallet-expenses-v2")) as Array<{ title: string; amount: number }>;
  const saved = expenses.find((e) => e.title === title);
  expect(saved, "ההוצאה לא נשמרה").toBeTruthy();
  expect(saved!.amount).toBeCloseTo(42.5);

  await page.goto("/wallet/history");
  await expect(page.getByText(title)).toBeVisible();
  const del = page.getByRole("button", { name: `מחיקת ההוצאה ${title}` });

  // ביטול — לא נמחק
  page.once("dialog", (d) => d.dismiss());
  await del.click();
  await expect(page.getByText(title)).toBeVisible();

  // אישור — נמחק גם מהמסך וגם מהאחסון
  page.once("dialog", (d) => d.accept());
  await del.click();
  // הודעת "בטל" (עד 8 שניות) מכילה את שם ההוצאה — בודקים רק את כפתור השורה ברשימה.
  await expect(del).toHaveCount(0);
  const after = (await readStorage(page, "design-preview-wallet-expenses-v2")) as Array<{ title: string }>;
  expect(after.some((e) => e.title === title)).toBe(false);

  expect(errors).toEqual([]);
});

test("הוספת הוצאה ריקה מציגה הודעת שגיאה ולא נשמרת", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/wallet/expense/new");
  await page.getByRole("button", { name: "שמור הוצאה" }).click();
  await expect(page.locator("#expense-error")).toBeVisible();
  await expect(page).toHaveURL(/\/wallet\/expense\/new/);
});

test("יצירת טיול חדש מעבירה לדף הטיול", async ({ page }) => {
  await seedTrip(page);
  const errors = collectErrors(page);
  await page.goto("/trips/new?country=FR");
  await page.getByLabel("תאריך התחלה").fill("2027-05-01");
  await page.getByLabel("תאריך סיום").fill("2027-05-08");
  await page.getByLabel("מבוגרים").fill("2");
  await page.getByRole("button", { name: "יצירת טיול" }).click();
  await expect(page).toHaveURL(/\/trips\/trip-/, { timeout: 10_000 });
  await expect(page.getByText("צרפת").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("שינוי סדר תחנות: חיצים עובדים, ו'איפוס' מחזיר את הסדר ולא מוחק תחנות", async ({ page }) => {
  await seedTrip(page);
  const errors = collectErrors(page);
  await page.goto("/route/reorder");
  const before = ((await readStorage(page, "design-preview-trip-stops-v1")) as Array<{ city: string }>).map((s) => s.city);
  expect(before.length).toBeGreaterThan(1);

  await page.getByRole("button", { name: `הזזת ${before[1]} למעלה` }).click();
  await page.getByRole("button", { name: "איפוס לסדר המקורי" }).click();
  await page.getByRole("button", { name: "שמור סדר חדש" }).click();
  await expect(page).toHaveURL(/\/route$/);
  const after = ((await readStorage(page, "design-preview-trip-stops-v1")) as Array<{ city: string }>).map((s) => s.city);
  expect(after).toEqual(before);

  await page.goto("/route/reorder");
  await page.getByRole("button", { name: `הזזת ${before[1]} למעלה` }).click();
  await page.getByRole("button", { name: "שמור סדר חדש" }).click();
  await expect(page).toHaveURL(/\/route$/);
  const swapped = ((await readStorage(page, "design-preview-trip-stops-v1")) as Array<{ city: string }>).map((s) => s.city);
  expect(swapped.slice(0, 2)).toEqual([before[1], before[0]]);
  expect(errors).toEqual([]);
});

test("אי אפשר להסיר מטבע שיש בו יתרה או הוצאות", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/wallet/currency/EUR");
  let message = "";
  page.once("dialog", (d) => {
    message = d.message();
    void d.accept();
  });
  await page.getByRole("button", { name: "הסרת המטבע מהארנק" }).click();
  await expect.poll(() => message).toContain("לא ניתן להסיר");
  await expect(page).toHaveURL(/\/wallet\/currency\/EUR/);
  const balances = (await readStorage(page, "design-preview-wallet-balances-v2")) as Array<{ code: string; balance: number }>;
  const eur = balances.find((b) => b.code === "EUR");
  expect(eur && eur.balance).not.toBe(0);
});
