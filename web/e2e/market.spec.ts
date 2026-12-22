import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// The market page (SPEC §5.14), market breadth (§6.9), "Where the price sits" (§6.3 metric 8) and
// the P/E against its history (§6.7). Breadth and trend come from jobs.analytics on the seed's fake
// prices; KO's P/E history is fake (after-analytics.sql).
test.describe("market and price trend", () => {
  test("the market page shows breadth and the sector table", async ({ page }, info) => {
    await login(page, "/market", { as: null });
    await expect(page.getByRole("heading", { name: "The market", level: 1 })).toBeVisible();
    const breadth = page.getByTestId("breadth");
    await expect(page.getByTestId("breadth-missing")).toHaveCount(0);
    await expect(page.getByTestId("breadth-sentence")).toContainText(/% of the stocks we follow closed above their 200-day average/);
    await expect(page.getByTestId("breadth-chart")).toBeVisible();
    await expect(page.getByTestId("highs-lows-chart")).toBeVisible();
    await expect(breadth.getByRole("link", { name: "How is this calculated?" }))
      .toHaveAttribute("href", "/about#breadth");

    const table = page.getByTestId("sector-table");
    await expect(page.getByTestId("sector-row-sp500")).toContainText("S&P 500");
    const rows = table.getByTestId("sector-row");
    expect(await rows.count()).toBeGreaterThanOrEqual(3);
    await expect(table.locator('[data-sector="Consumer Staples"]')).toBeVisible();
    // Every shaded cell carries its comparison with the S&P 500 in a title.
    const cell = table.locator("td[data-heat]").first();
    await expect(cell).toHaveAttribute("title", /S&P 500/);
    await expect(page.getByTestId("sectors")).toContainText("Owen and Griffiths");
    await page.screenshot({ path: `e2e/screenshots/market-${info.project.name}.png`, fullPage: true });
  });

  test("the homepage links to it with the latest breadth", async ({ page }, info) => {
    await login(page, "/", { as: null });
    const strip = page.getByTestId("market-strip");
    await expect(strip).toContainText(/% of stocks above their 200-day average/);
    await expect(page.getByTestId("market-link")).toHaveAttribute("href", "/market");
    // The top of the homepage, banner and strip together.
    const box = (await strip.boundingBox())!;
    await page.screenshot({
      path: `e2e/screenshots/market-strip-${info.project.name}.png`,
      clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: box.y + box.height + 16 },
    });
    await strip.getByRole("link", { name: "Market overview" }).click();
    await expect(page).toHaveURL(/\/market$/);
  });

  test("KO shows where its price sits", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const card = page.getByTestId("card-trend");
    await expect(card.getByRole("heading", { name: "Where the price sits" })).toBeVisible();
    await expect(page.getByTestId("trend-na")).toHaveCount(0);
    await expect(page.getByTestId("trend-phase")).toHaveText(/Uptrend|Downtrend|No clear trend/);
    await expect(page.getByTestId("trend-sentence")).toContainText("KO");
    await expect(page.getByTestId("trend-vs200")).toHaveText(/^[+−]\d+\.\d%$/);
    await expect(page.getByTestId("trend-rs")).toContainText("percentile");
    await expect(page.getByTestId("trend-chart")).toBeVisible();
    await expect(card).toContainText("not a forecast");
    await expect(card.getByRole("link", { name: "How is this calculated?" }))
      .toHaveAttribute("href", "/about#price-trend");
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `e2e/screenshots/trend-${info.project.name}.png` });
  });

  test("a member sees KO's P/E against its history", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const card = page.getByTestId("risk-pe_history");
    await expect(page.getByTestId("pe-sentence")).toHaveText(
      "At 23.4 times the last 12 months' earnings, the P/E is higher than in 52% of the months "
      + "since Dec 2021. Over that time it ranged from 17.8 to 29.5, with a median of 23.0; "
      + "8 months in 10 were between 19.9 and 27.5. The median P/E in Consumer Staples today is 21.3.",
    );
    // One P/E per session, from the closes and the dated earnings, not one per month.
    const chart = page.getByTestId("pe-chart");
    expect(Number(await chart.getAttribute("data-points"))).toBeGreaterThan(1000);
    await expect(card.getByTestId("reading")).toHaveText("23.4");
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `e2e/screenshots/risk-pe-${info.project.name}.png` });
  });

  test("the about page explains them", async ({ page }) => {
    await login(page, "/about", { as: null });
    await expect(page.getByTestId("about-price-trend")).toContainText("Weinstein");
    await expect(page.getByTestId("about-breadth")).toContainText("Connors");
    await expect(page.getByTestId("about-sectors")).toContainText("Owen and Robin Griffiths");
    await expect(page.getByTestId("about-pe-history")).toContainText("45 days");
  });
});
