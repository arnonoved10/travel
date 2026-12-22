import { expect, test } from "@playwright/test";
import { ids, readStorage, seedTrip, waitForHydration } from "./helpers";

const T = ids.tripId;

/** מטבע הבסיס שנבחר בהגדרות חל על הטיול הפעיל (שאותו קוראים הארנק והשותפים). */
test("מטבע בסיס מההגדרות משפיע על הטיול הפעיל", async ({ page }) => {
  await seedTrip(page);
  await page.goto("/settings");
  await waitForHydration(page);
  await page.getByTestId("settings-default-currency").click();
  await page.getByPlaceholder("חיפוש מטבע לפי קוד, שם או מדינה...").fill("USD");
  await page.getByTestId("currency-row-USD").first().click();
  await expect.poll(() => readStorage(page, `design-preview-wallet-basecurrency-v2::trip-${T}`)).toBe("USD");
});

/** רשימת אריזה חדשה מתחילה בלי שום פריט מסומן. */
test("רשימת אריזה חדשה — אף פריט לא מסומן", async ({ page }) => {
  await seedTrip(page);
  await page.addInitScript(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("design-preview-packing-v1")) localStorage.removeItem(k);
  });
  await page.goto("/packing");
  await waitForHydration(page);
  await expect(page.locator('input[type="checkbox"]').first()).toBeVisible();
  await expect(page.locator('input[type="checkbox"]:checked')).toHaveCount(0);
  await expect(page.getByText("0%", { exact: true })).toBeVisible();
});

/** אי אפשר להוסיף שני שותפים עם אותו שם. */
test("שותף בשם שכבר קיים נחסם", async ({ page }) => {
  await seedTrip(page);
  await page.goto(`/trips/${T}/companions`);
  await waitForHydration(page);
  const addCompanion = async (name: string) => {
    await page.getByRole("button", { name: "+ הוספת שותף" }).click();
    const sheet = page.getByRole("dialog", { name: "הוספת שותף" });
    await sheet.locator("input").first().fill(name);
    await sheet.getByRole("button", { name: "הוספה", exact: true }).click();
    return sheet;
  };
  const first = await addCompanion("בדיקת כפילות");
  await expect(first).toBeHidden();
  const second = await addCompanion("  בדיקת כפילות ");
  await expect(second.getByRole("alert")).toContainText("כבר יש שותף בשם הזה");
});
