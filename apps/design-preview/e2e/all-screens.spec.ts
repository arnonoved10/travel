import { expect, test } from "@playwright/test";
import { collectErrors, expectNoHorizontalOverflow, seedTrip } from "./helpers";
import { ROUTES } from "./routes";

/** כל מסכי האפליקציה: נטענים, בלי שגיאות, מימין-לשמאל, בלי גלישה הצידה. */


for (const route of ROUTES) {
  test(`המסך ${route} נטען תקין`, async ({ page }) => {
    await seedTrip(page);
    const errors = collectErrors(page);
    const res = await page.goto(route);
    expect(res?.status() ?? 0).toBeLessThan(400);
    await page.waitForLoadState("networkidle").catch(() => {});
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expectNoHorizontalOverflow(page);
    expect(errors, "שגיאות בדף").toEqual([]);
  });
}
