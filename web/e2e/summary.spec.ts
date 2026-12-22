import { expect, test } from "@playwright/test";
import { NO_SECTION_MENU, login } from "./helpers";

// The AI-written company summary (SPEC §6.5), from fake seeded text.
test.describe("M10: company summary", () => {
  test("KO: between the chart and the key stats, labelled as AI-written", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const card = page.getByTestId("stock-summary");
    await expect(card.getByRole("heading", { name: "At a glance" })).toBeVisible();
    await expect(page.getByTestId("summary-business")).toContainText("sells drinks concentrates");
    // "Lately": one bullet per stored line.
    const points = page.getByTestId("summary-recent").getByRole("listitem");
    await expect(points).toHaveCount(3);
    await expect(points.first()).toContainText("rose 8% over the past month");
    await expect(points.nth(2)).toHaveText("A management change followed in November.");
    await expect(page.getByTestId("summary-note")).toHaveText(
      "Written by AI (Claude) on 11 Dec 2026 from the annual report, SEC filings and headlines,"
      + " with prices to 10 Dec 2026. May contain mistakes; not investment advice.",
    );

    // Order on the page: chart, summary, key stats.
    const top = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const chartTop = await top("price-chart");
    const summaryTop = await top("stock-summary");
    const statsTop = await top("stat-market-cap");
    expect(chartTop).toBeLessThan(summaryTop);
    expect(summaryTop).toBeLessThan(statsTop);

    await card.scrollIntoViewIfNeeded();
    await card.screenshot({
      style: NO_SECTION_MENU, path: `e2e/screenshots/m10-summary-${info.project.name}.png`, animations: "disabled",
    });
  });

  test("a stock without a summary has no section", async ({ page }) => {
    await login(page, "/stock/BRK.B");
    await expect(page.getByTestId("stat-market-cap")).toBeVisible();
    await expect(page.getByTestId("stock-summary")).toHaveCount(0);
  });
});
