import { type Page, expect, test } from "@playwright/test";
import { login } from "./helpers";

// Risk and outlook (SPEC §6.7): members only. KO's document is fake (after-analytics.sql).

async function todaysTicker(page: Page): Promise<string> {
  await page.goto("/");
  const t = await page.getByTestId("pick-banner").getAttribute("data-ticker");
  expect(t).toBeTruthy();
  return t!;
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
    await expect(section.getByRole("link", { name: "How is this calculated?" })).toHaveCount(7);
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
