import { expect, test } from "@playwright/test";
import { login, withTodayPickLock } from "./helpers";

const today = () => new Date().toISOString().slice(0, 10); // pick dates are UTC dates

// The stock page's section menu, and the line on the company above the vote (SPEC §5.3).
test.describe("section menu", () => {
  test("stays at the top, marks the section being read and jumps to the others", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const menu = page.getByTestId("section-menu");
    const links = menu.getByRole("link");
    await expect(links).toHaveText(["Chart", "Analytics", "Financials", "Risk", "Peers", "Insiders", "News"]);
    await expect(menu.locator("[aria-current]")).toHaveCount(0);

    const targets: [string, string][] = [
      ["Risk", "Risk and outlook"], ["Financials", "Financial ratios"], ["News", "News and filings"],
      ["Peers", "Stocks that move alike"],
    ];
    for (const [link, heading] of targets) {
      await menu.getByRole("link", { name: link, exact: true }).click();
      await expect(menu.getByRole("link", { name: link, exact: true })).toHaveAttribute("aria-current", "location");
      await expect(menu.locator("[aria-current]")).toHaveCount(1);
      // The menu sits at the top of the screen and the section's title is just under it, not behind.
      const bar = (await menu.boundingBox())!;
      const title = (await page.getByRole("heading", { name: heading }).first().boundingBox())!;
      expect(Math.abs(bar.y)).toBeLessThan(1);
      expect(title.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(title.y).toBeLessThan(bar.y + bar.height + 60);
      // The marked link is in view in the row, which scrolls sideways on phones.
      const marked = (await menu.locator("[aria-current]").boundingBox())!;
      expect(marked.x).toBeGreaterThanOrEqual(0);
      expect(marked.x + marked.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    // The bar under it is the header's: yellow, as thick and as wide, and whole under the first link too.
    await page.goto("/lifestyle");
    const bar = (el: Element) => {
      const s = getComputedStyle(el, "::after");
      return [s.backgroundColor, s.height, s.left, s.right, s.borderTopLeftRadius];
    };
    const header = await page.getByTestId("header-tabs").locator("[aria-current]").evaluate(bar);
    expect(header).toEqual(["rgb(255, 212, 0)", "4px", "-6px", "-6px", "2px"]);
    await page.goto("/stock/KO");
    const chart = menu.getByRole("link", { name: "Chart" });
    await chart.click();
    await expect(chart).toHaveAttribute("aria-current", "location");
    expect(await chart.evaluate(bar)).toEqual(header);
    expect(await chart.evaluate((el) => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left))
      .toBeGreaterThanOrEqual(6);
    // No vote on a stock's own page, so nothing to go back to; and the page is no wider for the menu.
    await expect(page.getByTestId("back-to-vote")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await menu.getByRole("link", { name: "Financials" }).click();
    await page.screenshot({ path: `e2e/screenshots/section-menu-${info.project.name}.png` });
  });

  test("on today's stock it leads back to the vote once that is out of view", async ({ page }, info) => {
    const email = `menu-${info.project.name}@example.com`;
    await withTodayPickLock(async (db) => {
      const [ko] = await db<{ id: number }[]>`SELECT security_id AS id FROM securities WHERE ticker = 'KO'`;
      await db`INSERT INTO stock_of_the_day (pick_date, security_id, method)
               VALUES (${today()}::date, ${ko.id}, 'manual') ON CONFLICT (pick_date) DO NOTHING`;
      await db`DELETE FROM pick_votes WHERE user_id = ${`fake:${email}`}`;
      await login(page, "/", { as: email });
      const box = page.getByTestId("vote-box");
      const back = page.getByTestId("back-to-vote");
      await expect(box).toHaveAttribute("data-state", "open");
      await expect(back).toHaveCount(0);
      await page.getByTestId("section-menu").getByRole("link", { name: "Risk" }).click();
      await expect(back).toHaveText("↑ Back to vote");
      await page.screenshot({ path: `e2e/screenshots/section-menu-vote-${info.project.name}.png`, animations: "disabled" });
      await back.click();
      await expect(box).toBeInViewport();
      await expect(back).toHaveCount(0);

      // With one call made it still leads back to the other; with both made it is gone, also when the
      // page is opened after voting. The marked link shows that the menu has read the new position.
      const risk = page.getByTestId("section-menu").getByRole("link", { name: "Risk" });
      const toRisk = async () => {
        await risk.click();
        await expect(risk).toHaveAttribute("aria-current", "location");
        await expect(box).not.toBeInViewport();
      };
      for (const id of ["vote-7", "vote-90"]) {
        await page.getByTestId(id).getByRole("button", { name: "Up" }).click();
        await expect(page.getByTestId(id)).toHaveAttribute("data-state", "voted");
        await toRisk();
        await expect(back).toHaveCount(id === "vote-7" ? 1 : 0);
      }
      await page.screenshot({ path: `e2e/screenshots/section-menu-voted-${info.project.name}.png`, animations: "disabled" });
      await page.goto("/");
      await expect(box).toHaveAttribute("data-state", "voted");
      await toRisk();
      await expect(back).toHaveCount(0);
    });
  });

  test("one line on the company sits under its name and leads to the summary", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const intro = page.getByTestId("company-intro");
    await expect(intro).toContainText("Example line for the test site: sells drinks concentrates to bottlers worldwide.");
    await expect(intro).toContainText("AI-written");
    await page.screenshot({ path: `e2e/screenshots/company-intro-${info.project.name}.png` });
    await intro.getByRole("link", { name: "Read more about the company" }).click();
    await expect(page.getByTestId("stock-summary").getByRole("heading", { name: "At a glance" })).toBeInViewport();
    // A stock without a summary has no line.
    await page.goto("/stock/BRK.B");
    await expect(page.getByTestId("last-close")).toBeVisible();
    await expect(page.getByTestId("company-intro")).toHaveCount(0);
  });
});
