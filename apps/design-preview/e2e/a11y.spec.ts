import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { seedTrip } from "./helpers";
import { ROUTES } from "./routes";

/**
 * בדיקת נגישות אוטומטית (axe-core, תקני WCAG 2.2 AA) לכל מסך.
 * רצה בכרום בלבד — חישוב הניגודיות זהה בכל הדפדפנים, ואין טעם לשלש את זמן הריצה.
 */
const AXE_SOURCE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

for (const route of ROUTES) {
  test(`נגישות: ${route}`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "בדיקת נגישות רצה בכרום בלבד");
    await seedTrip(page);
    await page.goto(route);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.addScriptTag({ content: AXE_SOURCE });
    const violations = await page.evaluate(async () => {
      // @ts-expect-error — axe נטען לדף דרך addScriptTag
      const result = await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        resultTypes: ["violations"],
      });
      return (result.violations as { id: string; nodes: { html: string }[] }[]).map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`);
    });
    expect(violations, "בעיות נגישות").toEqual([]);
  });
}
