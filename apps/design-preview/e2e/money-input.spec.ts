import { expect, test } from "@playwright/test";
import { collectErrors, readStorage, seedTrip } from "./helpers";

/** שדות כסף: פסיק עשרוני, סכום שלילי ולחיצה כפולה על שמירה. */

type StoredBooking = { id: string; title: string; hotelPriceAmount?: number };
type StoredExpense = { title: string; amount: number; bookingId?: string };

test("מחיר מלון עם פסיק עשרוני נשמר בדיוק (לא פי 10/100, לא נמחק)", async ({ page }) => {
  await seedTrip(page);
  const errors = collectErrors(page);
  const title = `מלון פסיק ${Date.now()}`;

  await page.goto("/bookings/new?category=hotel");
  await page.waitForLoadState("networkidle"); // ספארי: מילוי לפני hydration מתאפס
  await page.getByLabel("שם ההזמנה").fill(title);
  await page.getByRole("textbox", { name: "מחיר המלון", exact: true }).fill("120,50");
  await page.getByRole("button", { name: "שמירת ההזמנה" }).click();
  await expect(page).toHaveURL(/\/bookings\/bk-/);

  const bookings = (await readStorage(page, "design-preview-bookings-v1")) as StoredBooking[];
  const saved = bookings.find((b) => b.title === title);
  expect(saved, "ההזמנה לא נשמרה").toBeTruthy();
  expect(saved!.hotelPriceAmount).toBeCloseTo(120.5);

  const expenses = (await readStorage(page, "design-preview-wallet-expenses-v2")) as StoredExpense[];
  const linked = expenses.find((e) => e.bookingId === saved!.id);
  expect(linked, "הוצאת המלון לא נוצרה").toBeTruthy();
  expect(linked!.amount).toBeCloseTo(120.5);

  expect(errors).toEqual([]);
});

test("מחיר מלון שלילי מציג שגיאה ולא נשמר", async ({ page }) => {
  await seedTrip(page);
  const title = `מלון שלילי ${Date.now()}`;

  await page.goto("/bookings/new?category=hotel");
  await page.waitForLoadState("networkidle"); // ספארי: מילוי לפני hydration מתאפס
  await page.getByLabel("שם ההזמנה").fill(title);
  await page.getByRole("textbox", { name: "מחיר המלון", exact: true }).fill("-300");
  await page.getByRole("button", { name: "שמירת ההזמנה" }).click();

  await expect(page.locator("#booking-error")).toContainText("שלילי");
  await expect(page).toHaveURL(/\/bookings\/new/);
  const bookings = ((await readStorage(page, "design-preview-bookings-v1")) ?? []) as StoredBooking[];
  expect(bookings.some((b) => b.title === title)).toBe(false);
});

test("לחיצה כפולה מהירה על שמירת הוצאה יוצרת רשומה אחת בלבד", async ({ page }) => {
  await seedTrip(page);
  const errors = collectErrors(page);
  const title = `כפולה ${Date.now()}`;

  await page.goto("/wallet/expense/new");
  await page.waitForLoadState("networkidle"); // ספארי: מילוי לפני hydration מתאפס
  await page.getByLabel("סכום", { exact: true }).fill("10");
  await page.getByLabel("שם ההוצאה").fill(title);
  // שתי לחיצות בהפרש 50ms — לפני שהמסך מספיק לעבור.
  await page.getByRole("button", { name: "שמור הוצאה" }).evaluate(async (btn: HTMLElement) => {
    btn.click();
    await new Promise((r) => setTimeout(r, 50));
    btn.click();
  });
  await expect(page).toHaveURL(/\/wallet$/);

  const expenses = (await readStorage(page, "design-preview-wallet-expenses-v2")) as StoredExpense[];
  expect(expenses.filter((e) => e.title === title)).toHaveLength(1);

  expect(errors).toEqual([]);
});
