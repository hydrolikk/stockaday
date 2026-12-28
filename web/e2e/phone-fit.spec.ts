import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login } from "./helpers";

// SPEC §5.4: readable at a 360 px width. No page scrolls sideways on a phone: wide tables scroll
// inside their own box. The width is polled, as the charts follow the window after the first paint.
const PAGES = [
  "/", "/market", "/stock/KO", "/past-picks", "/screener", "/watchlist", "/leaderboard", "/blog",
  "/blog/staples-steady-as-banks-wobble-2026-12-04", "/lifestyle", "/lifestyle/books", "/about", "/pricing", "/account", "/notifications",
  "/admin", "/terms", "/privacy", "/disclaimer", "/delete-account",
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

// The stock header (SPEC §5.4): a long name used to push the price under the watchlist button.
for (const as of [ADMIN_EMAIL, null]) {
  test(`the price stays beside the ticker whatever the name's length (${as ? "member" : "visitor"})`, async ({ page }) => {
    test.skip(test.info().project.name !== "phone", "a phone's width");
    await page.setViewportSize({ width: 360, height: 800 });
    await login(page, "/", { as });
    const header = page.locator("section[aria-labelledby='stock-title']");
    await expect(header.getByRole("button", { name: "Add to watchlist" })).toHaveCount(as ? 1 : 0);
    const heights: number[] = [];
    for (const [name, sector] of [
      ["Acme Ltd.", "Energy"], ["Consolidated Technology Corporation", "Materials"],
      ["Northern Lights Entertainment Holdings Corporation", "Consumer Discretionary"],
    ]) {
      const at = await header.evaluate((el, [name, sector]) => {
        const title = el.querySelector("h1")!, meta = title.nextElementSibling!;
        title.textContent = name;
        meta.lastElementChild!.lastChild!.textContent = sector;
        const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
        const button = el.querySelector("button");
        return {
          header: box(el), title: box(title), ticker: box(meta.firstElementChild!), sector: box(meta.lastElementChild!),
          price: box(el.querySelector("[data-testid='last-close']")!.parentElement!), last: box(button ?? meta),
        };
      }, [name, sector]);
      expect(at.price.top, name).toBeGreaterThanOrEqual(at.title.bottom - 1); // the name has the full width
      expect(at.price.top, name).toBeLessThan(at.last.bottom); // and the price is not under the rest
      expect(at.price.left, name).toBeGreaterThan(at.last.right);
      expect(at.price.right, name).toBeCloseTo(at.header.right, 0);
      // A sector without room beside the price takes a second line whole, in line with the ticker.
      if (sector === "Consumer Discretionary") {
        expect(at.sector.top).toBeGreaterThanOrEqual(at.ticker.bottom - 1);
        expect(at.sector.left).toBeCloseTo(at.ticker.left, 0);
        expect(at.sector.height).toBeLessThan(30);
      } else {
        expect(at.sector.top).toBeCloseTo(at.ticker.top, -1);
      }
      heights.push(at.header.height);
      if (name.startsWith("Consolidated")) {
        await page.screenshot({ path: `e2e/screenshots/stock-header-${as ? "member" : "visitor"}-phone.png`, clip: { x: 0, y: 0, width: 360, height: 400 } });
      }
    }
    expect(heights[1] - heights[0]).toBeLessThan(32); // a longer name costs its own second line only
  });
}
