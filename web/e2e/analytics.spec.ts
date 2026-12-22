import { expect, test } from "@playwright/test";
import { NO_SECTION_MENU, login } from "./helpers";

// M6: the analytics section on KO (seeded fake prices, analytics from the real job) and the
// /about methodology page.
test.describe("M6: analytics", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("five cards with their numbers, charts and links to /about", async ({ page }, info) => {
    const section = page.getByTestId("analytics");
    await expect(section).toHaveAttribute("data-as-of", "2026-12-11");
    for (const id of ["earnings", "volatility", "ytd", "drawdown", "volume"]) {
      const card = page.getByTestId(`card-${id}`);
      await expect(card).toBeVisible();
      await expect(card.getByRole("link", { name: "How is this calculated?" }))
        .toHaveAttribute("href", `/about#${id}`);
    }

    // 1. Earnings: 12 releases, bars and S&P markers.
    await expect(page.getByTestId("earnings-sentence")).toContainText("Earnings days move this stock");
    await expect(page.getByTestId("earnings-up")).toContainText("of the last 12 releases");
    await expect(page.getByTestId("earnings-chart")).toHaveAttribute("data-bars", "12");
    await expect(page.getByTestId("market-marker")).toHaveCount(12);

    // 2. KO is seeded to follow the market's daily noise at about 0.6x.
    const beta = Number((await page.getByTestId("vol-beta").textContent())!.replace("−", "-"));
    expect(beta).toBeGreaterThan(0.3);
    expect(beta).toBeLessThan(0.9);
    await expect(page.getByTestId("beta-sentence")).toContainText("It was less sensitive than average to market moves");
    await expect(page.getByTestId("volatility-sentence")).toContainText("this stock’s price swung");

    // 3. One peer in Consumer Staples (KOF).
    await expect(page.getByTestId("ytd-sector")).toBeVisible();
    await expect(page.getByTestId("ytd-percentile")).toContainText("100th percentile");
    await expect(page.getByTestId("ytd-chart")).toBeVisible();

    // 4. Drawdown chart over 5 years of weekly points.
    const points = Number(await page.getByTestId("drawdown-chart").getAttribute("data-points"));
    expect(points).toBeGreaterThan(250);

    // 5. Four earnings-day spikes (news or filings nearby) and 15 Jun 2026 (none).
    await expect(page.getByTestId("vol-spikes")).toHaveText("5");
    await expect(page.getByTestId("vol-explained")).toHaveText("4 of 5that day or the trading day before");
    await expect(page.getByTestId("card-volume")).toContainText("Spikes with nearby news or filings");
    const spikes = page.getByTestId("spike");
    await expect(spikes).toHaveCount(5);
    await expect(spikes.first()).toContainText("27 Oct 2026");
    // Only the event that says most shows; "See more" opens the rest, and closes them again.
    const fd = spikes.first().getByRole("link", { name: "Regulation FD disclosure" });
    await expect(spikes.first().getByRole("link")).toHaveText("8-K — Earnings release (Item 2.02)");
    await expect(fd).toBeHidden();
    await spikes.first().getByRole("button", { name: "See more (1)" }).click();
    await expect(fd).toBeVisible();
    await spikes.first().getByRole("button", { name: "See less" }).click();
    await expect(fd).toBeHidden();
    await expect(spikes.nth(1).getByRole("button")).toHaveCount(0); // one event: nothing to open
    const june = spikes.filter({ hasText: "15 Jun 2026" });
    await expect(june).toHaveAttribute("data-explained", "0");
    await expect(june).toContainText("No filing or headline that day or the trading day before");

    // The same spikes as orange volume bars in the price chart (1Y range), among grey ones.
    const chart = page.getByTestId("price-chart");
    await expect(chart).toHaveAttribute("data-spike-count", "5");
    await expect(chart).toHaveAttribute("data-volume-bars", await chart.getAttribute("data-points") ?? "");
    await expect(page.getByTestId("spike-legend")).toBeVisible();

    // Hover layers show a tooltip.
    await page.getByTestId("earnings-chart").scrollIntoViewIfNeeded();
    const box = (await page.getByTestId("earnings-hover").boundingBox())!;
    await page.mouse.move(box.x + box.width - 5, box.y + box.height / 2);
    await expect(page.getByTestId("earnings-chart").getByText("Abnormal")).toBeVisible();
    await page.mouse.move(0, 0);

    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m6-analytics-${info.project.name}.png` });
  });

  test("the methodology page has every formula section", async ({ page }, info) => {
    await page.getByRole("link", { name: "How is this calculated?" }).first().click();
    await expect(page).toHaveURL(/\/about#earnings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("How the analytics are calculated");
    for (const id of ["notation", "earnings", "volatility", "ytd", "drawdown", "volume"]) {
      await expect(page.getByTestId(`about-${id}`)).toBeVisible();
    }
    await expect(page.getByTestId("about-volatility")).toContainText("5 years of monthly returns");
    await expect(page.getByTestId("about-ytd")).toContainText("including stocks delisted later");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `e2e/screenshots/m6-about-${info.project.name}.png`, fullPage: true });
  });
});
