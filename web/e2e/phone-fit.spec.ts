import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login } from "./helpers";

// SPEC §5.4: readable at a 360 px width. No page scrolls sideways on a phone: wide tables scroll
// inside their own box. The width is polled, as the charts follow the window after the first paint.
const PAGES = [
  "/", "/market", "/stock/KO", "/past-picks", "/watchlist", "/leaderboard", "/blog",
  "/blog/staples-steady-as-banks-wobble-2026-12-04", "/lifestyle", "/lifestyle/books", "/about", "/pricing", "/account",
  "/admin", "/terms", "/privacy", "/disclaimer",
];

for (const width of [412, 360]) {
  test(`no page is wider than a ${width} px phone`, async ({ page }) => {
    test.skip(test.info().project.name !== "phone", "a phone's width");
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 860 });
    await login(page, "/", { as: ADMIN_EMAIL });
    for (const path of PAGES) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBeLessThan(400);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: path })
        .toBeLessThanOrEqual(width);
      if (path === "/leaderboard") {
        // A player's profile, the first one listed.
        const player = await page.locator('main a[href^="/player/"]').first().getAttribute("href");
        await page.goto(player!);
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: player! })
          .toBeLessThanOrEqual(width);
      }
    }
  });
}

// Every period fits on a phone (market.spec.ts); with less room, such as enlarged text, it scrolls.
test("a sector table without enough room scrolls inside its card, the names staying put", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "a phone's width");
  await login(page, "/market", { as: null });
  await page.setViewportSize({ width: 240, height: 800 });
  const scroller = page.getByTestId("sector-table").locator("..");
  const name = page.getByTestId("sector-row").first().locator("td").first();
  const before = (await name.boundingBox())!.x;
  expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await scroller.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  // Within the table's 2 px cell spacing.
  expect(Math.abs((await name.boundingBox())!.x - before)).toBeLessThanOrEqual(2);
});
