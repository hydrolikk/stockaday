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
    // 14 December has a price for one stock only (after-analytics.sql): it is skipped.
    await expect(page.getByTestId("breadth-sentence")).toContainText("On 11 Dec 2026");
    await expect(page.getByTestId("sectors")).toContainText("up to 11 Dec 2026");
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

  test("every period of the sector table fits, down to small phones", async ({ page }, info) => {
    await login(page, "/market", { as: null });
    const table = page.getByTestId("sector-table");
    if (info.project.name === "phone") {
      await page.setViewportSize({ width: 360, height: 780 });
      await page.getByTestId("sectors").screenshot({ path: "e2e/screenshots/market-sectors-phone.png" });
    }
    // The longest names, whichever sectors the seed has, and five-character returns.
    await table.evaluate((t) => {
      const rows = [...t.querySelectorAll('[data-testid="sector-row"]')];
      ["Communication Services", "Consumer Discretionary"].forEach((name, i) => {
        rows[i].querySelector("td")!.firstChild!.textContent = name;
        rows[i].querySelectorAll("td[data-heat]").forEach((c) => { c.firstChild!.textContent = "−10.8"; });
      });
    });
    const widths = info.project.name === "phone" ? [320, 344, 360, 390, 412, 640] : [641, 768, 1280];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      const hidden = await table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
      expect(hidden, `hidden at ${width} px`).toBeLessThanOrEqual(0);
      const phone = width <= 640;
      await expect(table.locator("thead")).toContainText(phone ? "YTD" : "Year to date", { useInnerText: true });
    }
  });

  test("the homepage's Market tab leads to it", async ({ page }, info) => {
    await login(page, "/", { as: null });
    // Today's stock comes right under the banner, with no line on the market in between.
    await expect(page.getByTestId("pick-banner")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("The market on");
    await expect(page.getByTestId("vote-box")).toContainText("Closes in"); // the countdown starts in the browser
    await page.screenshot({ path: `e2e/screenshots/home-top-${info.project.name}.png` });
    await page.getByTestId("market-link").click();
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
