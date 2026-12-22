import { expect, test } from "@playwright/test";
import { NO_SECTION_MENU, login } from "./helpers";

// M9: the financial ratios subsection (seeded fake statement items; the card from the real
// analytics job) and /about#ratios.
test.describe("M9: financial ratios", () => {
  test("scrolling sideways keeps the ratio names and group titles in place", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "the table only scrolls sideways on a phone");
    await login(page, "/stock/KO");
    const table = page.getByTestId("ratios-table");
    await table.scrollIntoViewIfNeeded();
    const title = page.getByTestId("ratios-profitability").locator("th").first();
    const name = page.getByTestId("ratio-roe").locator("th");
    await expect(title).toHaveText("Profitability");
    const before = [(await title.boundingBox())!.x, (await name.boundingBox())!.x];
    await table.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    expect(await table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect([(await title.boundingBox())!.x, (await name.boundingBox())!.x]).toEqual(before);
    await table.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m9-ratios-scrolled-${info.project.name}.png` });
  });

  test("KO: five groups, newest column first, statements behind them", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const card = page.getByTestId("card-ratios");
    await expect(card.getByRole("heading", { name: "Financial ratios" })).toBeVisible();
    await expect(card.getByRole("link", { name: "How is this calculated?" })).toHaveAttribute("href", "/about#ratios");

    const table = page.getByTestId("ratios-table");
    const heads = table.locator("thead th");
    await expect(heads).toHaveText([
      "Ratio", /^Latest \(TTM\)12 months to Sep 2026$/, /^FY2025/, /^FY2024/, /^FY2023/, /^FY2022/,
      /^Sector median/,
    ]);
    for (const g of ["profitability", "activity", "financing", "liquidity", "solvency"]) {
      await expect(page.getByTestId(`ratios-${g}`)).toBeVisible();
    }
    // Net income 12.0B on equity 28.0B in FY2025; 12.48B on 29.0B over the latest 12 months.
    const roe = page.getByTestId("ratio-roe").locator("td");
    await expect(roe.nth(0)).toHaveText("43.0%");
    await expect(roe.nth(1)).toHaveText("42.9%");
    await expect(page.getByTestId("ratio-current_ratio").locator("td").nth(1)).toHaveText("1.25×");
    await expect(page.getByTestId("ratio-days_inventory").locator("td").nth(1)).toHaveText("91 days");
    // Price-to-book only for the latest column.
    const pb = page.getByTestId("ratio-price_to_book").locator("td");
    await expect(pb.nth(1)).toHaveText("n/a");
    await expect(pb.nth(1)).toHaveAttribute("title", /latest column only/);
    // Formula on the ratio name; one company in the sector, so no median.
    await expect(page.getByTestId("ratio-roe").getByRole("link")).toHaveAttribute("title", "Net income / Shareholders' equity");
    await expect(page.getByTestId("sector-roe")).toHaveText("n/a");
    await expect(page.getByTestId("sector-roe")).toHaveAttribute("title", /at least 5 are needed/);
    await expect(page.getByTestId("standing-roe")).toHaveAttribute("data-standing", "none");
    await expect(page.getByTestId("ratios-notes")).toContainText("Net income: includes minority interests.");

    // Show the numbers: each value links to its report and names its tag.
    const numbers = page.getByTestId("ratios-numbers");
    await numbers.getByText("Show the numbers").click();
    const revenue = page.getByTestId("item-revenue").locator("td").nth(1);
    await expect(revenue).toHaveText("$46.0B");
    await expect(revenue).toHaveAttribute("title", "us-gaap:Revenues");
    await expect(revenue.getByRole("link")).toHaveAttribute("href", /example-2026-01-27-10q\.htm$/);
    await expect(page.getByTestId("item-gross_profit").locator("td").nth(1))
      .toHaveAttribute("title", /^revenue − cost_of_revenue/);
    await numbers.getByText("Show the numbers").click();

    // DuPont and leverage.
    await expect(page.getByTestId("card-dupont")).toBeVisible();
    await expect(page.getByTestId("dupont-roe")).toContainText("42.9%");
    await expect(page.getByTestId("leverage-chart")).toHaveAttribute("data-bars", "4");
    await expect(page.getByTestId("leverage-sentence")).toHaveText(
      /^In FY2025 the return on equity \(ROE\) was [\d.]+%\. Without debt, we estimate it would have been [\d.]+%: borrowing raised it\.$/);
    await expect(page.getByTestId("leverage-chart")).toContainText("Actual ROE");
    await expect(page.getByTestId("leverage-chart")).toContainText("Estimated ROE without debt");

    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m9-ratios-${info.project.name}.png` });
    const charts = page.getByTestId("card-dupont");
    await charts.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/m9-dupont-leverage-${info.project.name}.png` });
  });

  test("phones scroll the table sideways with the ratio names fixed", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone layout");
    await login(page, "/stock/KO");
    const scroll = page.getByTestId("ratios-table");
    const sizes = await scroll.evaluate((el) => [el.scrollWidth, el.clientWidth]);
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
    const name = page.getByTestId("ratio-roe").locator("th");
    const before = (await name.boundingBox())!.x;
    await scroll.evaluate((el) => el.scrollBy(200, 0));
    expect((await name.boundingBox())!.x).toBeCloseTo(before, 0);
  });

  test("BRK.B: an insurer with several share classes; FRGN: a foreign filer", async ({ page }, info) => {
    await login(page, "/stock/BRK.B");
    // Ratios with no value in any column are left out, and named under the table.
    await expect(page.getByTestId("ratio-current_ratio")).toHaveCount(0);
    await expect(page.getByTestId("ratio-book_value_per_share")).toHaveCount(0);
    await expect(page.getByTestId("ratios-liquidity")).toHaveCount(0);
    await expect(page.getByTestId("ratios-hidden")).toContainText("Not shown, as BRK.B has no value for them:");
    await expect(page.getByTestId("ratios-hidden")).toContainText("Current ratio");
    await expect(page.getByTestId("ratios-hidden")).toContainText("Book value per share");
    await expect(page.getByTestId("ratio-roe").locator("td").first()).toHaveText("13.7%");
    // A dot left of each ratio compares BRK.B with its sector (fake sector figures).
    await expect(page.getByTestId("standing-roe")).toHaveAttribute("data-standing", "good");
    await expect(page.getByTestId("standing-roe")).toHaveAttribute(
      "aria-label", /^Better than most Financials companies: 80th percentile/,
    );
    await expect(page.getByTestId("standing-net_margin")).toHaveAttribute("data-standing", "same");
    await expect(page.getByTestId("standing-debt_ratio")).toHaveAttribute("data-standing", "bad");
    await expect(page.getByTestId("standing-debt_ratio")).toHaveAttribute("aria-label", /lower is better/);
    await expect(page.getByTestId("standing-roa")).toHaveAttribute("data-standing", "none");
    await expect(page.getByTestId("standing-legend")).toContainText("better than most");
    await page.getByTestId("card-ratios").scrollIntoViewIfNeeded();
    await page.getByTestId("card-ratios").screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m9-brk-b-${info.project.name}.png` });

    await page.goto("/stock/FRGN");
    await expect(page.getByTestId("ratios-na")).toContainText("foreign filers report under IFRS");
  });

  test("the methodology page explains the ratios", async ({ page }, info) => {
    await login(page, "/about");
    const about = page.getByTestId("about-ratios");
    await expect(about).toBeVisible();
    await expect(about).toContainText("Return on equity (ROE)");
    await expect(about).toContainText("estimated ROE without debt");
    await about.screenshot({ path: `e2e/screenshots/m9-about-ratios-${info.project.name}.png` });
  });
});
