import { expect, test, type Page } from "@playwright/test";
import { collectErrors, ids, seedTrip } from "./helpers";

/**
 * שחזור גיבוי (BUG-3 / BUG-11): שחזור לא נכתב לפני אישור מפורש, גיבוי של
 * טיול אחר מציג אזהרה, וקובץ עם רשומות פגומות נדחה בלי לשנות דבר.
 * הטיול הפעיל הוא "איטליה" מהנתונים הזרועים; "יפן" הוא טיול שני (עתידי)
 * שנוסף כאן. כל הנתונים בדיוניים.
 */

const ITALY = ids.tripId;
const JAPAN = "trip-e2e-japan";
const EXPENSES_KEY = "design-preview-wallet-expenses-v2";
const key = (tripId: string) => `${EXPENSES_KEY}::trip-${tripId}`;

const JAPAN_EXPENSE = { id: "tx-e2e-japan-1", title: "ראמן בטוקיו", category: "מסעדות", currency: "JPY", amount: 1200, date: "2027-03-02", paymentMethod: "cash" };
const BACKUP_EXPENSE = { id: "tx-e2e-backup-1", title: "הוצאה מהגיבוי", category: "אחר", currency: "JPY", amount: 999, date: "2027-03-03", paymentMethod: "cash" };

function backupFile(extra: Record<string, unknown>) {
  const payload = { version: 3, balances: [{ code: "JPY", balance: 5000, spent: 999, lastUpdated: "2027-03-03" }], expenses: [BACKUP_EXPENSE], ...extra };
  return { name: "wallet-backup-test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(payload)) };
}

async function openBackupWithJapanTrip(page: Page) {
  await seedTrip(page);
  await page.goto("/backup");
  await page.evaluate(
    ({ japanId, japanKey, japanExpense }) => {
      const trips = JSON.parse(localStorage.getItem("design-preview-custom-trips-v1") ?? "[]");
      trips.push({ name: "יפן", countryCode: "JP", startDate: "2027-03-01", endDate: "2027-03-10", nights: 9, adults: 2, children: 0, id: japanId, status: "upcoming", travelers: 2 });
      localStorage.setItem("design-preview-custom-trips-v1", JSON.stringify(trips));
      localStorage.setItem(japanKey, JSON.stringify([japanExpense]));
    },
    { japanId: JAPAN, japanKey: key(JAPAN), japanExpense: JAPAN_EXPENSE },
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "שחזור נתוני הארנק" })).toBeVisible();
}

function rawItem(page: Page, k: string) {
  return page.evaluate((storageKey) => localStorage.getItem(storageKey), k);
}

test("שחזור גיבוי של טיול אחר: חלון אישור עם אזהרה, וביטול לא משנה כלום", async ({ page }) => {
  const errors = collectErrors(page);
  await openBackupWithJapanTrip(page);
  const italyBefore = await rawItem(page, key(ITALY));
  const japanBefore = await rawItem(page, key(JAPAN));
  expect(italyBefore).toBeTruthy();

  await page.getByTestId("backup-restore-input").setInputFiles(backupFile({ tripId: JAPAN, tripName: "יפן" }));

  const dialog = page.getByRole("dialog", { name: "אישור שחזור גיבוי" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("הגיבוי הזה שייך לטיול אחר");
  await expect(dialog.getByRole("alert")).toContainText("יפן");
  await expect(dialog.getByRole("alert")).toContainText("איטליה");
  await expect(dialog.getByRole("button", { name: 'שחזור לטיול "יפן"' })).toBeVisible();
  await expect(dialog.getByRole("button", { name: 'שחזור בכל זאת לטיול הפעיל "איטליה"' })).toBeVisible();

  await dialog.getByRole("button", { name: "ביטול" }).click();
  await expect(dialog).toBeHidden();

  expect(await rawItem(page, key(ITALY))).toBe(italyBefore);
  expect(await rawItem(page, key(JAPAN))).toBe(japanBefore);
  expect(errors).toEqual([]);
});

test("שחזור גיבוי של טיול אחר לטיול שאליו הוא שייך: הטיול הפעיל לא נדרס", async ({ page }) => {
  const errors = collectErrors(page);
  await openBackupWithJapanTrip(page);
  const italyBefore = await rawItem(page, key(ITALY));

  await page.getByTestId("backup-restore-input").setInputFiles(backupFile({ tripId: JAPAN, tripName: "יפן" }));
  const dialog = page.getByRole("dialog", { name: "אישור שחזור גיבוי" });
  await dialog.getByRole("button", { name: 'שחזור לטיול "יפן"' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('נתוני הארנק שוחזרו מהגיבוי לטיול "יפן"')).toBeVisible();

  expect(await rawItem(page, key(ITALY))).toBe(italyBefore);
  const japan = JSON.parse((await rawItem(page, key(JAPAN))) ?? "[]") as Array<{ id: string }>;
  expect(japan.map((e) => e.id)).toEqual([BACKUP_EXPENSE.id]);
  expect(errors).toEqual([]);
});

test("גיבוי ישן בלי מזהה טיול: אישור עם אזהרה, וביטול לא משנה כלום", async ({ page }) => {
  await openBackupWithJapanTrip(page);
  const italyBefore = await rawItem(page, key(ITALY));

  await page.getByTestId("backup-restore-input").setInputFiles(backupFile({ version: 2 }));
  const dialog = page.getByRole("dialog", { name: "אישור שחזור גיבוי" });
  await expect(dialog.getByRole("alert")).toContainText("נוצר בגרסה ישנה");
  await dialog.getByRole("button", { name: "ביטול" }).click();
  await expect(dialog).toBeHidden();
  expect(await rawItem(page, key(ITALY))).toBe(italyBefore);
});

test("קובץ עם רשומות פגומות נדחה בלי חלון אישור ובלי שינוי", async ({ page }) => {
  const errors = collectErrors(page);
  await openBackupWithJapanTrip(page);
  const italyBefore = await rawItem(page, key(ITALY));

  await page.getByTestId("backup-restore-input").setInputFiles(backupFile({ tripId: ITALY, tripName: "איטליה", expenses: [{ ...BACKUP_EXPENSE, amount: "abc" }] }));
  await expect(page.getByText(/קובץ הגיבוי פגום/)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "אישור שחזור גיבוי" })).toHaveCount(0);
  expect(await rawItem(page, key(ITALY))).toBe(italyBefore);

  // הארנק ממשיך להיטען בלי NaN ובלי קריסה.
  await page.goto("/wallet");
  await expect(page.getByText("NaN")).toHaveCount(0);
  expect(errors).toEqual([]);
});
