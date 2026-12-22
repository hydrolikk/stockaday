import { expect, test } from "@playwright/test";
import { dots, login, selectChartType, selectRange } from "./helpers";

// Chart views (SPEC §5.3): line, gain/loss and candlesticks, picked with a segmented control.
test.describe("chart types", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("three views; the pick is kept for the next page", async ({ page }, info) => {
    const chart = page.getByTestId("price-chart");
    const types = page.getByRole("group", { name: "Chart type" });
    const toggle = page.getByTestId("chart-type-toggle");
    const phone = await toggle.isVisible();
    if (phone) {
      // Phones: one button with the current view; the views open as a menu.
      await expect(toggle).toHaveAccessibleName("Chart type: Line");
      await expect(types).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
    }
    await expect(types.getByRole("button")).toHaveText(["Line", "Gain/loss", "Candles"]);
    await expect(types.getByRole("button", { name: "Line" })).toHaveAttribute("aria-pressed", "true");
    if (phone) {
      await page.screenshot({
        path: `e2e/screenshots/chart-type-menu-${info.project.name}.png`,
        clip: (await page.locator("section", { has: chart }).boundingBox())!,
      });
      await page.keyboard.press("Escape");
      await expect(types).toBeHidden();
      await expect(toggle).toBeFocused();
    }
    await expect(chart).toHaveAttribute("data-chart-type", "line");

    await selectChartType(page, "Gain/loss");
    await expect(chart).toHaveAttribute("data-chart-type", "gainloss");
    if (phone) {
      await expect(types).toBeHidden(); // picking closes the menu
      await expect(toggle).toHaveAccessibleName("Chart type: Gain/loss");
    }
    await page.mouse.move(0, 0);
    await page.getByTestId("price-chart").locator("canvas").first().waitFor();
    await page.screenshot({
      path: `e2e/screenshots/chart-gainloss-${info.project.name}.png`,
      clip: (await page.locator("section", { has: chart }).boundingBox())!,
    });

    await selectChartType(page, "Candles");
    await expect(chart).toHaveAttribute("data-chart-type", "candles");
    await selectRange(page, "1M");
    // The readout stays one line: price, date and volume, no open/high/low.
    await expect(page.getByTestId("readout-ohlc")).toHaveCount(0);
    // Event dots still draw, on top of the wicks.
    expect((await dots(page)).length).toBeGreaterThan(0);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `e2e/screenshots/chart-candles-${info.project.name}.png`,
      clip: (await page.locator("section", { has: chart }).boundingBox())!,
    });

    await page.reload();
    await expect(chart).toHaveAttribute("data-chart-type", "candles");
    await selectChartType(page, "Line");
    await expect(chart).toHaveAttribute("data-chart-type", "line");
    await expect(page.getByTestId("readout-ohlc")).toHaveCount(0);
  });

  test("the segmented controls' thumb slides under the chosen option", async ({ page }, info) => {
    const ranges = page.getByTestId("time-ranges");
    await expect(ranges).toHaveAttribute("data-thumb", "");
    // How far the thumb is from the button: 0 once it has slid under it.
    const off = (group: typeof ranges, label: string) => async () => {
      const t = (await group.locator("> span[aria-hidden]").boundingBox())!;
      const b = (await group.getByRole("button", { name: label, exact: true }).boundingBox())!;
      return Math.max(Math.abs(t.x - b.x), Math.abs(t.width - b.width));
    };
    for (const label of ["5Y", "1M", "Max"]) {
      await ranges.getByRole("button", { name: label, exact: true }).click();
      await expect.poll(off(ranges, label)).toBeLessThan(1.5);
    }
    if (info.project.name === "desktop") {
      const types = page.getByTestId("chart-types");
      await selectChartType(page, "Candles");
      await expect.poll(off(types, "Candles")).toBeLessThan(1.5);
      await page.mouse.move(0, 0);
      const head = (await page.locator("section", { has: page.getByTestId("price-chart") }).boundingBox())!;
      await page.screenshot({ path: `e2e/screenshots/chart-toggles-${info.project.name}.png`,
        clip: { x: head.x, y: head.y, width: head.width, height: 130 } });
      await selectChartType(page, "Line");
    }
  });

  test("phones: time ranges in one row under the chart; wide screens: above it", async ({ page }, info) => {
    const chart = page.getByTestId("price-chart");
    const ranges = page.getByTestId("time-ranges");
    const c = (await chart.boundingBox())!;
    const buttons = ranges.getByRole("button");
    await expect(buttons).toHaveCount(7);
    const boxes = await Promise.all((await buttons.all()).map((b) => b.boundingBox()));
    const tops = new Set(boxes.map((b) => Math.round(b!.y)));
    expect(tops.size).toBe(1); // a single row
    const r = (await ranges.boundingBox())!;
    if (info.project.name === "phone") {
      expect(r.y).toBeGreaterThan(c.y + c.height - 1);
      for (const b of boxes) expect(b!.height).toBeGreaterThanOrEqual(40);
      const legend = page.getByTestId("chart-legend");
      await expect(legend.getByText("Volume spike", { exact: true })).toBeHidden();
      await expect(legend.getByText("Spike", { exact: true })).toBeVisible();
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `e2e/screenshots/chart-phone-layout-${info.project.name}.png`,
        clip: (await page.locator("section", { has: chart }).boundingBox())!,
      });
    } else {
      expect(r.y + r.height).toBeLessThan(c.y);
      await expect(page.getByTestId("chart-type-toggle")).toBeHidden();
    }
  });
});
