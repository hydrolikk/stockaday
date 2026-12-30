import { type Page, expect, test } from "@playwright/test";
import { login } from "./helpers";

// The loading placeholder and the shared button style (SPEC §5.4).

/** Holds back a page's content (not its prefetch) until the returned function is called. */
async function hold(page: Page, pathname: string): Promise<() => void> {
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route((url) => url.pathname === pathname, async (route) => {
    const h = route.request().headers();
    if (h.rsc && !h["next-router-prefetch"] && !h["next-router-segment-prefetch"]) await gate;
    await route.continue().catch(() => {}); // the page may have moved on
  });
  return release;
}

const loading = (page: Page) => page.getByTestId("page-loading");
const marked = (page: Page) => page.getByTestId("header-tabs").locator("[data-marked]");

test("a tab moves at once and shows the shape of its page until it arrives", async ({ page }, info) => {
  await login(page, "/past-picks");
  const release = await hold(page, "/market");
  await expect(marked(page)).toHaveText("Archive");
  await expect(loading(page)).toHaveCount(0);

  await page.getByTestId("market-link").click();
  await expect(marked(page)).toHaveText("Market");
  // A phone's strip brings it into view, clear of the 40 px fade at its edges.
  const strip = (await page.getByTestId("header-tabs").boundingBox())!;
  const tab = (await marked(page).boundingBox())!;
  expect(tab.x).toBeGreaterThanOrEqual(strip.x + 40);
  expect(tab.x + tab.width).toBeLessThanOrEqual(strip.x + strip.width - 40);
  await expect(loading(page)).toHaveAttribute("data-kind", "rows");
  await expect(loading(page).getByRole("status")).toHaveText("Loading…");
  // Over the old page, under the header.
  const [cover, header] = await Promise.all([loading(page).boundingBox(), page.getByTestId("header-tabs").boundingBox()]);
  expect(cover!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
  await expect(page).toHaveURL(/\/past-picks$/);
  await page.screenshot({ path: `e2e/screenshots/loading-rows-${info.project.name}.png`, animations: "disabled" });

  release();
  await expect(page.getByRole("heading", { name: "The market" })).toBeVisible();
  await expect(loading(page)).toHaveCount(0);
  await expect(marked(page)).toHaveText("Market");
});

test("a link low on a page keeps its place for Back", async ({ page }, info) => {
  await login(page, "/stock/KO");
  const link = page.getByTestId("corr-raw-most-row").first().locator("a");
  const href = (await link.getAttribute("href"))!;
  const release = await hold(page, href);
  await link.scrollIntoViewIfNeeded();
  const scroll = () => page.evaluate(() => Math.round(window.scrollY));
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const [before, full] = [await scroll(), await height()];
  expect(before).toBeGreaterThan(400);

  await link.click();
  await expect(loading(page)).toHaveAttribute("data-kind", "stock");
  await expect(loading(page)).toBeInViewport({ ratio: 0.9 }); // follows the window, though the header is far above
  expect(Math.abs(await scroll() - before)).toBeLessThan(3);
  await page.screenshot({ path: `e2e/screenshots/loading-stock-${info.project.name}.png`, animations: "disabled" });

  release();
  await page.waitForURL(`**${href}`);
  await expect(loading(page)).toHaveCount(0);
  await expect.poll(scroll).toBeLessThan(50);
  await page.goBack();
  await page.waitForURL("**/stock/KO");
  // Once the charts are drawn: they must not push the page down after its place is restored.
  await expect(page.locator('[data-testid="earnings-chart"] svg')).toBeVisible();
  await expect.poll(height).toBe(full);
  await expect.poll(async () => Math.abs(await scroll() - before)).toBeLessThan(60);
});

test("the menu and the search show it too", async ({ page }, info) => {
  await login(page, "/past-picks");
  const release = await hold(page, "/account");
  await page.getByTestId("menu-button").click();
  await page.getByTestId("site-menu").getByRole("link", { name: "Account" }).click();
  await expect(page.getByTestId("site-menu")).toBeHidden();
  await expect(loading(page)).toHaveAttribute("data-kind", "text");
  release();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(loading(page)).toHaveCount(0);

  const releaseStock = await hold(page, "/stock/BRK.B");
  if (info.project.name === "phone") await page.getByTestId("search-button").click();
  await page.getByRole("banner").getByRole("combobox", { name: "Search stocks" }).fill("berk");
  await page.getByRole("banner").getByRole("option").filter({ hasText: "BRK.B" }).click();
  await expect(loading(page)).toHaveAttribute("data-kind", "stock");
  releaseStock();
  await page.waitForURL("**/stock/BRK.B");
  await expect(loading(page)).toHaveCount(0);
});

test("a missing stock still answers 404, and a visitor's watchlist still redirects", async ({ page }) => {
  await login(page, "/past-picks", { as: null });
  expect((await page.request.get("/stock/NOPE", { maxRedirects: 0 })).status()).toBe(404);
  expect((await page.request.get("/watchlist", { maxRedirects: 0 })).status()).toBe(307);
});

test("a button shrinks while pressed, but not with reduced motion", async ({ page }) => {
  await login(page, "/past-picks", { as: null });
  const button = page.getByRole("link", { name: "Join the waiting list" });
  const transform = () => button.evaluate((el) => getComputedStyle(el).transform);
  const press = async () => {
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  const letGo = async () => { await page.mouse.move(2, 2); await page.mouse.up(); }; // off the link: no click
  expect(await transform()).toBe("none");
  await press();
  await expect.poll(transform).toBe("matrix(0.97, 0, 0, 0.97, 0, 0)");
  await letGo();
  await expect.poll(transform).toBe("none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await press();
  await expect.poll(() => button.evaluate((el) => el.matches(":active"))).toBe(true);
  expect(await transform()).toBe("none");
  await letGo();
});
