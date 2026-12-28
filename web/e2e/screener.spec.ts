import { type Page, expect, test } from "@playwright/test";
import { login } from "./helpers";

// The screener (SPEC §5.15), members only. Seeded: KO and BRK.B are large, all six stocks are calm,
// only KO has the financial scores and an insider purchase, BRK.A barely trades, OLDCO is delisted.

const tickers = (page: Page) => page.getByTestId("screen-row").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.ticker));
/** On phones the filters are folded behind a button. */
async function openFilters(page: Page) {
  const button = page.getByRole("button", { name: /^Filters/ });
  if (await button.isVisible() && (await button.getAttribute("aria-expanded")) === "false") await button.click();
}

test("a member filters, sorts and goes back", async ({ page }, info) => {
  await login(page, "/screener");
  await expect(page.getByTestId("header-tabs").getByRole("link", { name: "Screener" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("screen-total")).toHaveText("5 stocks match");
  expect((await tickers(page)).slice(0, 2)).toEqual(["KO", "BRK.B"]); // the largest first, then no size
  await page.screenshot({ path: `e2e/screenshots/screener-${info.project.name}.png`, fullPage: true });

  await openFilters(page);
  await page.getByLabel("Company size").selectOption({ label: "Large: $10B or more" });
  await expect(page).toHaveURL(/\/screener\?size=large$/);
  await expect(page.getByTestId("screen-total")).toContainText("2 stocks match");
  await page.getByLabel("Sort by").selectOption({ label: "Lowest P/E" });
  await expect(page).toHaveURL(/\?size=large&sort=pe$/);
  await expect.poll(() => tickers(page)).toEqual(["BRK.B", "KO"]);
  await page.getByLabel("Financial strength").selectOption({ label: "Strong: 7 to 9 of 9" });
  await expect.poll(() => tickers(page)).toEqual(["KO"]);
  const ko = page.getByTestId("screen-row");
  for (const text of ["$405.0B", "27.7", "About usual", "16%", "Strong 7/9", "Safe zone", "1 bought"]) await expect(ko).toContainText(text);
  await page.screenshot({ path: `e2e/screenshots/screener-filtered-${info.project.name}.png`, fullPage: true });

  // Back undoes the last filter, and the menus follow.
  await page.goBack();
  await expect.poll(() => tickers(page)).toEqual(["BRK.B", "KO"]);
  await expect(page.getByLabel("Financial strength")).toHaveValue("");
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/screener\?sort=pe$/); // the order isn't a filter
  await expect(page.getByTestId("screen-total")).toHaveText("5 stocks match");

  await page.getByTestId("screen-row").filter({ hasText: "The Coca-Cola Company" }).getByRole("link", { name: "KO" }).click();
  await expect(page).toHaveURL(/\/stock\/KO$/);
});

test("a ready-made screen shows as many stocks as it says", async ({ page }) => {
  await login(page, "/screener");
  const giants = page.getByTestId("preset-giants");
  await expect(giants).toHaveText("Large and calm2");
  await giants.click();
  await expect(giants).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("screen-total")).toContainText("2 stocks match");
  await openFilters(page);
  await expect(page.getByLabel("Price swings")).toHaveValue("calm");
  // Once something else is chosen it is no longer that screen.
  await page.getByRole("combobox", { name: "Sector", exact: true }).selectOption("Financials");
  await expect.poll(() => tickers(page)).toEqual(["BRK.B"]);
  await expect(giants).not.toHaveAttribute("aria-current", "true");
});

test("barely traded stocks show only when asked for, delisted ones never", async ({ page }) => {
  await login(page, "/screener?sort=name");
  expect(await tickers(page)).toEqual(["BRK.B", "FRGN", "KO", "KOF", "META"]);
  await openFilters(page);
  await page.getByLabel("Include stocks under $2 and barely traded ones").check();
  await expect.poll(() => tickers(page)).toEqual(["BRK.A", "BRK.B", "FRGN", "KO", "KOF", "META"]);
});

test("each filter finds its stocks, and a stock without the figure is left out", async ({ page }) => {
  await login(page, "/screener");
  for (const [query, expected] of [
    ["sector=Consumer+Staples", ["KO", "KOF"]], ["pe=mid", ["BRK.B"]], ["pe=high", ["KO"]], ["past=usual", ["KO"]], ["past=low", []],
    ["swings=wide", []], ["trend=bottom20", ["KOF"]], ["bankruptcy=safe", ["KO"]], ["strength=weak", []], ["insiders=1", ["KO"]], ["insiders=2", []],
  ] as const) {
    await page.goto(`/screener?${query}`);
    expect(await tickers(page), query).toEqual(expected);
  }
  await expect(page.getByTestId("screen-total")).toContainText("No stock matches");
  await expect(page.getByTestId("screen-empty")).toBeVisible();
});

test("a made-up address is ignored, not an error", async ({ page }) => {
  await login(page, "/screener");
  for (const query of ["page=99", "page=-1", "sort=cap%3BDROP", "sector=%27+OR+1%3D1--", "size[]=large", "size=__proto__", "thin=1%27", "strength=strong%00"]) {
    const res = await page.goto(`/screener?${query}`);
    expect(res?.status(), query).toBe(200);
    await expect(page.getByTestId("screen-total"), query).toContainText("5 stocks match");
  }
});

test("without JavaScript the filters are a plain form", async ({ page, browser, baseURL }) => {
  await login(page, "/screener");
  const plain = await browser.newContext({ baseURL, javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: page.viewportSize() });
  const p = await plain.newPage();
  await p.goto("/screener");
  await p.getByLabel("Financial strength").selectOption("strong");
  await p.getByRole("button", { name: "Show stocks" }).click();
  await expect(p.getByTestId("screen-total")).toContainText("1 stock matches");
  await plain.close();
});

test("on a phone the stocks come first and the filters unfold", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "a phone's width");
  await login(page, "/screener");
  const button = page.getByRole("button", { name: /^Filters/ });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Company size")).toBeHidden();
  // The first stock is on the first screen.
  const row = (await page.getByTestId("screen-row").first().boundingBox())!;
  expect(row.y).toBeLessThan(page.viewportSize()!.height - 100);
  await button.click();
  await page.getByLabel("Company size").selectOption("large");
  await expect(button).toHaveText("Filters1 in use");
  await expect(page.getByLabel("Company size")).toBeVisible(); // still open, to choose another
  await page.screenshot({ path: "e2e/screenshots/screener-filters-phone.png" });
});

for (const as of [null, "free@example.com"]) {
  test(`${as ? "a free account" : "a visitor"} sees how many stocks match, not which`, async ({ page }, info) => {
    await login(page, "/screener?size=large", { as });
    await expect(page.getByTestId("paywall")).toContainText("Members filter every stock");
    await expect(page.getByTestId("screener-teaser")).toHaveText("Large and calm2 stocks match");
    await expect(page.getByTestId("screen-row")).toHaveCount(0);
    const html = await page.content();
    for (const secret of ["BRK.B", "Berkshire", "169.3"]) expect(html).not.toContain(secret);
    await expect(page.getByTestId("header-tabs").getByRole("link", { name: "Screener" })).toHaveCount(0);
    if (!as) await page.screenshot({ path: `e2e/screenshots/screener-paywall-${info.project.name}.png`, fullPage: true });
  });
}

test("the membership page lists what members get", async ({ page }) => {
  await login(page, "/pricing", { as: null });
  for (const perk of ["Every company", "Screener", "Risk and outlook", "Watchlist and comparator", "Search and archive", "No sponsored cards"]) {
    await expect(page.getByRole("listitem").filter({ hasText: perk })).toBeVisible();
  }
});
