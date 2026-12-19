import { expect, test } from "@playwright/test";
import { collectErrors, ids, readStorage, seedTrip } from "./helpers";

/** ביטול מלון ששולם: שואלים על החזר, וההוצאה בארנק יורדת לסכום שנשאר. */
const HOTEL = "bk-d9ddde17-c3b8-49cc-a41d-15a150ef5303"; // מלון סנטה מריה רומא, 900 EUR במזומן
const BALANCES = `design-preview-wallet-balances-v2::trip-${ids.tripId}`;
const eur = async (page: import("@playwright/test").Page) => ((await readStorage(page, BALANCES)) as Array<{ code: string; balance: number }>).find((b) => b.code === "EUR")!.balance;
const EXPENSES = `design-preview-wallet-expenses-v2::trip-${ids.tripId}`;

test("ביטול מלון עם החזר חלקי מוריד את ההוצאה, ואפשר לעדכן את ההחזר אחר כך", async ({ page }) => {
  await seedTrip(page);
  const errors = collectErrors(page);
  await page.goto(`/bookings/${HOTEL}`);
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "ביטול הזמנה" }).click();
  const sheet = page.getByRole("dialog", { name: "ביטול ההזמנה" });
  await expect(sheet).toBeVisible();
  // יציאה בלי לבטל — לא משנה כלום.
  await sheet.getByRole("button", { name: "חזרה בלי לבטל" }).click();
  await expect(page.getByText("ההזמנה בוטלה")).toHaveCount(0);

  const before = await eur(page);
  await page.getByRole("button", { name: "ביטול הזמנה" }).click();
  await sheet.getByRole("button", { name: "החזר חלקי" }).click();
  await sheet.getByLabel("סכום ההחזר (EUR)").fill("950");
  await sheet.getByRole("button", { name: "ביטול ההזמנה" }).click();
  await expect(sheet.getByRole("alert")).toContainText("קטן מהמחיר");

  await sheet.getByLabel("סכום ההחזר (EUR)").fill("600");
  await expect(sheet.getByText("העלות בפועל שתירשם בטיול")).toContainText("300");
  await sheet.getByRole("button", { name: "ביטול ההזמנה" }).click();
  await expect(page.getByText("ההזמנה בוטלה")).toBeVisible();
  await expect(page.getByText("עלות בפועל").first()).toContainText("300");
  await expect(page.getByText(/^ההחזר נרשם/)).toBeVisible();

  const after = (await readStorage(page, EXPENSES)) as Array<{ bookingId?: string; amount: number; title: string }>;
  const hotelExpense = after.find((e) => e.bookingId === HOTEL);
  expect(hotelExpense?.amount).toBe(300);
  expect(hotelExpense?.title).toContain("בוטל");
  // המלון שולם במזומן: ההחזר (600) חוזר ליתרת היורו.
  expect(await eur(page)).toBeCloseTo(before + 600);

  // ההחזר המלא הגיע מאוחר יותר — מעדכנים: ההוצאה נשארת בסכום 0 (עם כל פרטיה).
  await page.getByRole("button", { name: "עדכון ההחזר" }).click();
  const edit = page.getByRole("dialog", { name: "עדכון ההחזר" });
  await edit.getByRole("button", { name: "החזר מלא" }).click();
  await edit.getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("הוחזר במלואו")).toBeVisible();
  // אין הודעת "בטל" שהייתה מחזירה את ההוצאה.
  await expect(page.getByRole("button", { name: "בטל" })).toHaveCount(0);
  await expect
    .poll(async () => ((await readStorage(page, EXPENSES)) as Array<{ bookingId?: string; amount: number }>).find((e) => e.bookingId === HOTEL)?.amount)
    .toBe(0);
  expect(await eur(page)).toBeCloseTo(before + 900);

  expect(errors).toEqual([]);
});
