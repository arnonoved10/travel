import { expect, test, type Page } from "@playwright/test";
import { ids, seedTrip } from "./helpers";

/**
 * מחיקת שתי הוצאות ברצף: תמונת הקבלה של כל אחת נמחקת מהמכשיר כשחלון
 * ה"בטל" שלה נסגר (באג קודם: התמונה של הראשונה נשארה לעולם). ו"בטל"
 * משחזר את ההוצאה יחד עם התמונה.
 */
const KEY = `design-preview-wallet-expenses-v2::trip-${ids.tripId}`;
const A = { id: "tx-e2e-rc-a", title: "קבלה ראשונה", receiptId: "rcpt-e2e-a" };
const B = { id: "tx-e2e-rc-b", title: "קבלה שנייה", receiptId: "rcpt-e2e-b" };
const C = { id: "tx-e2e-rc-c", title: "קבלה שלישית", receiptId: "rcpt-e2e-c" };

async function setup(page: Page) {
  await seedTrip(page);
  // ההוצאות נכתבות לפני שהאפליקציה נטענת (אחרת היא עלולה לשמור את המצב שלה מעליהן).
  await page.addInitScript(
    ({ key, rows }) => {
      if (sessionStorage.getItem("__e2e_receipts")) return;
      const list = JSON.parse(localStorage.getItem(key) ?? "[]");
      for (const r of rows) list.unshift({ ...r, category: "אחר", currency: "EUR", amount: 5, date: new Date().toISOString().slice(0, 10), paymentMethod: "cash", paidBy: "me" });
      localStorage.setItem(key, JSON.stringify(list));
      sessionStorage.setItem("__e2e_receipts", "1");
    },
    { key: KEY, rows: [A, B, C] },
  );
  await page.goto("/wallet/history");
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("design-preview-images-v1", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("images");
        req.onsuccess = () => {
          const tx = req.result.transaction("images", "readwrite");
          for (const r of rows) tx.objectStore("images").put("data:image/png;base64,AAAA", r.receiptId);
          tx.oncomplete = () => { req.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    [A, B, C],
  );
}

function imageExists(page: Page, id: string) {
  return page.evaluate(
    (imageId) =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open("design-preview-images-v1", 1);
        req.onsuccess = () => {
          const get = req.result.transaction("images", "readonly").objectStore("images").get(imageId);
          get.onsuccess = () => { resolve(get.result !== undefined); req.result.close(); };
          get.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
    id,
  );
}

test("שתי מחיקות ברצף מוחקות את שתי תמונות הקבלה; ביטול שומר את התמונה", async ({ page }) => {
  await setup(page);
  page.on("dialog", (d) => d.accept());

  await page.getByRole("button", { name: `מחיקת ההוצאה ${A.title}` }).click();
  await page.getByRole("button", { name: `מחיקת ההוצאה ${B.title}` }).click();
  // ההודעה של המחיקה הראשונה הוחלפה — התמונה שלה כבר נמחקת.
  await expect.poll(() => imageExists(page, A.receiptId)).toBe(false);
  // ביטול המחיקה השנייה: ההוצאה חוזרת והתמונה נשמרת.
  await page.getByRole("button", { name: "בטל" }).click();
  await expect(page.getByRole("button", { name: `מחיקת ההוצאה ${B.title}` })).toBeVisible();
  expect(await imageExists(page, B.receiptId)).toBe(true);

  // מחיקה שלישית בלי ביטול: התמונה נמחקת כשההודעה נסגרת (עד 8 שניות).
  await page.getByRole("button", { name: `מחיקת ההוצאה ${C.title}` }).click();
  await expect.poll(() => imageExists(page, C.receiptId), { timeout: 12_000 }).toBe(false);
  expect(await imageExists(page, B.receiptId)).toBe(true);
});

test("רענון באמצע חלון 'בטל' לא משאיר תמונה יתומה; 'בטל' ואז רענון שומר אותה", async ({ page }) => {
  await setup(page);
  page.on("dialog", (d) => d.accept());
  // מחיקה ורענון מיד — המחיקה נקטעת, ומושלמת בטעינה הבאה.
  await page.getByRole("button", { name: `מחיקת ההוצאה ${A.title}` }).click();
  await expect(page.getByRole("button", { name: "בטל" })).toBeVisible();
  await page.reload();
  await expect.poll(() => imageExists(page, A.receiptId)).toBe(false);
  // מחיקה, "בטל", רענון — התמונה נשארת וההוצאה חוזרת.
  await page.getByRole("button", { name: `מחיקת ההוצאה ${B.title}` }).click();
  await page.getByRole("button", { name: "בטל" }).click();
  await expect(page.getByRole("button", { name: `מחיקת ההוצאה ${B.title}` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: `מחיקת ההוצאה ${B.title}` })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await imageExists(page, B.receiptId)).toBe(true);
});

test("מחיקה ממסך עריכת ההוצאה: 'בטל' מופיע במסך הארנק ומחזיר את ההוצאה עם התמונה", async ({ page }) => {
  await setup(page);
  page.on("dialog", (d) => d.accept());
  await page.goto(`/wallet/expense/new?edit=${C.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "מחיקת ההוצאה" }).click();
  await expect(page).toHaveURL(/\/wallet$/);
  await page.getByRole("button", { name: "בטל" }).click();
  await expect
    .poll(async () => ((await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]"), KEY)) as Array<{ id: string }>).some((e) => e.id === C.id))
    .toBe(true);
  expect(await imageExists(page, C.receiptId)).toBe(true);
});
