import { expect, test } from "@playwright/test";
import { dots, login, selectRange } from "./helpers";

// Chart views (SPEC §5.3): line, gain/loss and candlesticks, picked with a button group.
test.describe("chart types", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("three views; the pick is kept for the next page", async ({ page }, info) => {
    const chart = page.getByTestId("price-chart");
    const types = page.getByRole("group", { name: "Chart type" });
    await expect(types.getByRole("button")).toHaveText(["Line", "Gain/loss", "Candles"]);
    await expect(types.getByRole("button", { name: "Line" })).toHaveAttribute("aria-pressed", "true");
    await expect(chart).toHaveAttribute("data-chart-type", "line");

    await types.getByRole("button", { name: "Gain/loss" }).click();
    await expect(chart).toHaveAttribute("data-chart-type", "gainloss");
    await page.mouse.move(0, 0);
    await page.getByTestId("price-chart").locator("canvas").first().waitFor();
    await page.screenshot({
      path: `e2e/screenshots/chart-gainloss-${info.project.name}.png`,
      clip: (await page.locator("section", { has: chart }).boundingBox())!,
    });

    await types.getByRole("button", { name: "Candles" }).click();
    await expect(chart).toHaveAttribute("data-chart-type", "candles");
    await selectRange(page, "1M");
    // The readout shows the last session's open, high and low (fixed in the seed).
    await expect(page.getByTestId("readout-ohlc")).toHaveText("O $94.93 · H $95.65 · L $94.13");
    // Event dots still draw, on top of the wicks.
    expect((await dots(page)).length).toBeGreaterThan(0);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `e2e/screenshots/chart-candles-${info.project.name}.png`,
      clip: (await page.locator("section", { has: chart }).boundingBox())!,
    });

    await page.reload();
    await expect(chart).toHaveAttribute("data-chart-type", "candles");
    await types.getByRole("button", { name: "Line" }).click();
    await expect(page.getByTestId("readout-ohlc")).toHaveCount(0);
  });
});
