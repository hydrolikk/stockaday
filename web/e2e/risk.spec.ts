import { type Page, expect, test } from "@playwright/test";
import { login } from "./helpers";

// Risk and outlook (SPEC §6.7): members only. KO's document is fake (after-analytics.sql).

async function todaysTicker(page: Page): Promise<string> {
  await page.goto("/");
  const t = await page.getByTestId("pick-banner").getAttribute("data-ticker");
  expect(t).toBeTruthy();
  return t!;
}

async function hoverMiddle(page: Page, chart: string) {
  const el = page.getByTestId(chart);
  await el.scrollIntoViewIfNeeded();
  const box = (await el.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 3 });
}

test.describe("risk and outlook", () => {
  test("a member sees every card on KO", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const section = page.getByTestId("risk");
    await expect(section).toBeVisible();
    await expect(page.getByTestId("risk-locked")).toHaveCount(0);
    await expect(section).toContainText("not recommendations or forecasts");
    await expect(page.getByTestId("altman-zone")).toHaveText("Safe zone");
    await expect(section.getByTestId("risk-altman")).toContainText("Z″ = 3.21, above 2.6");
    await expect(page.getByTestId("piotroski-score")).toHaveText("7 / 9 · Strong");
    await expect(page.getByTestId("beneish-flag")).toHaveText("No warning sign");
    await expect(page.getByTestId("var95")).toHaveText("−1.5%");
    await expect(page.getByTestId("regime")).toHaveText("Calmer than usual");
    await expect(page.getByTestId("factor-quality")).toContainText("87 · Top 20%");
    await expect(page.getByTestId("factor-value")).toContainText("38 · Below middle");
    await expect(page.getByTestId("dcf-sentence")).toContainText(
      "The price assumes free cash flow grows by about 6.1% a year for the next 10 years, then 2.5% forever.",
    );
    await expect(page.getByTestId("dcf-sentence")).toContainText("Revenue grew 4.1% a year");
    await expect(page.getByTestId("trend-table").locator("tbody tr")).toHaveCount(4);
    await expect(section.getByRole("link", { name: "How is this calculated?" })).toHaveCount(11);
    // GARCH in the bad-days card, the beta over time and the daily moves.
    await expect(page.getByTestId("garch-sentence")).toContainText(
      "GARCH reads today's volatility at 16.0% a year, close to its usual level of 16.0%",
    );
    await expect(page.getByTestId("beta-path-sentence")).toContainText("about 0.60× as much as the S&P 500");
    await expect(page.getByTestId("beta-chart")).toBeVisible();
    await expect(page.getByTestId("moves-sentence")).toContainText(
      "had 11 days beyond 3 standard deviations; a normal curve expects about 2",
    );
    await expect(page.getByTestId("moves-big")).toHaveText("11");
    // The reading above each chart follows the crosshair, like the price chart's.
    const beta = page.getByTestId("risk-beta_path");
    await expect(beta.getByTestId("reading")).toHaveText("0.60");
    await hoverMiddle(page, "beta-chart");
    await expect(beta.getByTestId("reading")).not.toHaveText("0.60");
    const moves = page.getByTestId("risk-moves");
    await expect(moves.getByTestId("reading")).toHaveText("±1.01%");
    await expect(moves.getByTestId("moves-bar")).toHaveCount(42);
    await hoverMiddle(page, "moves-chart");
    await expect(moves.getByTestId("reading")).toHaveText(/^\d+ days$/);
    await expect(moves).toContainText("A normal curve expects");
    await expect(moves.getByTestId("moves-chart-cursor")).toBeVisible();
    await page.mouse.move(1, 1);
    await expect(moves.getByTestId("reading")).toHaveText("±1.01%");
    await beta.scrollIntoViewIfNeeded();
    await page.getByTestId("risk-beta_path").screenshot({ path: `e2e/screenshots/risk-beta-${info.project.name}.png` });
    await page.getByTestId("risk-moves").screenshot({ path: `e2e/screenshots/risk-moves-${info.project.name}.png` });
    // Stocks that would have balanced it: past figures, partners linked, a hindsight caveat.
    const balance = section.getByTestId("risk-portfolio");
    await expect(balance.getByRole("heading")).toHaveText("Stocks that would have balanced it");
    await expect(page.getByTestId("portfolio-sentence")).toContainText(
      "would have had a Sharpe ratio of 0.81, against 0.18 for KO alone",
    );
    const rows = page.getByTestId("portfolio-table").locator("tbody tr");
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText("KO31%");
    await expect(balance.getByRole("link", { name: "META", exact: true }))
      .toHaveAttribute("href", "/stock/META");
    await expect(page.getByTestId("mix-sharpe")).toHaveText("0.81");
    // The five stocks and the mix, each named; the one nearest the pointer is read out.
    const dots = page.getByTestId("frontier-chart").locator("circle");
    await expect(dots).toHaveCount(6);
    await expect(balance.getByTestId("reading")).toHaveText("Mix");
    await dots.nth(2).hover();
    await expect(balance.getByTestId("reading")).toHaveText("META");
    await expect(balance).toContainText("return 31.2% a year");
    await page.mouse.move(1, 1);
    await expect(balance.getByTestId("reading")).toHaveText("Mix");
    await expect(page.getByTestId("portfolio-caveat")).toContainText("not a recommendation");
    await expect(balance).not.toContainText(/\bbuy (now|these)\b/i);
    const box = await page.getByTestId("frontier-chart").boundingBox();
    expect(box!.width).toBeGreaterThan(200);
    await balance.scrollIntoViewIfNeeded();
    await balance.screenshot({ path: `e2e/screenshots/risk-portfolio-${info.project.name}.png` });
    // After the analytics, before the correlations.
    const order = await page.evaluate(() => {
      const an = document.querySelector('[data-testid="analytics"]');
      const r = document.querySelector('[data-testid="risk"]');
      return !!an && !!r && !!(an.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order).toBe(true);
    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ path: `e2e/screenshots/risk-outlook-${info.project.name}.png` });

    await page.getByTestId("risk-dcf").getByRole("link", { name: "How is this calculated?" }).click();
    await expect(page).toHaveURL(/\/about#reverse-dcf$/);
    await expect(page.getByTestId("about-reverse-dcf")).toContainText("Expectations Investing");
    await page.goBack();
    await page.getByTestId("risk-portfolio").getByRole("link", { name: "How is this calculated?" }).click();
    await expect(page).toHaveURL(/\/about#balance$/);
    await expect(page.getByTestId("about-balance")).toContainText("Ledoit and Wolf");
  });

  test("a financial company says why there is no bankruptcy score", async ({ page }) => {
    await login(page, "/stock/BRK.B");
    const section = page.getByTestId("risk");
    await expect(section).toBeVisible();
    await expect(section.getByTestId("risk-altman")).toContainText("Not meaningful for banks");
  });

  test("a visitor sees a locked teaser on today's pick", async ({ page }, info) => {
    await login(page, "/", { as: null });
    await expect(page.getByTestId("risk-locked")).toBeVisible();
    await expect(page.getByTestId("risk")).toHaveCount(0);
    const ticker = await todaysTicker(page);
    await page.goto(`/stock/${ticker}`);
    const locked = page.getByTestId("risk-locked");
    await expect(locked).toContainText("Altman Z-score");
    await expect(locked.getByRole("link", { name: "Unlock with a membership" }))
      .toHaveAttribute("href", "/pricing");
    await expect(page.getByTestId("piotroski-score")).toHaveCount(0);
    await locked.scrollIntoViewIfNeeded();
    await locked.screenshot({ path: `e2e/screenshots/risk-locked-${info.project.name}.png` });
  });
});
