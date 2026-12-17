import { expect, test } from "@playwright/test";
import { collectErrors, expectNoHorizontalOverflow, ids, seedTrip } from "./helpers";

/** כל מסכי האפליקציה: נטענים, בלי שגיאות, מימין-לשמאל, בלי גלישה הצידה. */
const T = ids.tripId;
const ROUTES = [
  "/", `/activities/${ids.act}`, "/backup", `/bookings/${ids.bookingFlight}`, `/bookings/${ids.bookingTransport}`, "/bookings/new", "/bookings",
  "/currencies", "/documents", "/emergency", "/expenses", "/flights", "/help", "/login", "/map", `/map/place/${ids.stop}`, "/more", "/nearby",
  "/notifications", "/packing", "/planner", "/privacy", "/profile", "/register", "/rental", "/route", "/route/reorder", "/search", "/settings",
  "/stats", "/terms", "/tracker", "/transport", `/trips/${T}/companions`, `/trips/${T}`, `/trips/${T}/plan/add`, `/trips/${T}/plan`,
  `/trips/${T}/report`, "/trips/new", "/trips", "/wallet/add", `/wallet/cards/${ids.card}`, "/wallet/cards", "/wallet/convert", "/wallet/currency/EUR",
  "/wallet/deposit/new", "/wallet/deposits", "/wallet/expense/batch", "/wallet/expense/new", "/wallet/expense/scan", "/wallet/history", "/wallet", "/wallet/reports", "/weather",
];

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
