import { expect, test } from "@playwright/test";
import { NO_SECTION_MENU, login } from "./helpers";

// Metric 7: stocks that move alike, from the real analytics job on the seeded (fake) prices.
test.describe("Metric 7: correlations", () => {
  test("KO lists the stocks that move most like and against it", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const section = page.getByTestId("correlations");
    await expect(section.getByRole("heading", { name: "Stocks that move alike" })).toBeVisible();
    for (const id of ["corr-raw-most", "corr-raw-least", "corr-adj-most", "corr-adj-least"]) {
      await expect(page.getByTestId(id)).toBeVisible();
      await expect(page.getByTestId(`${id}-row`).first()).toBeVisible();
    }
    // Other stocks only, each linking to its page.
    const tickers = await page.getByTestId("corr-raw-most-row").locator("a").allTextContents();
    expect(tickers).not.toContain("KO");
    await expect(page.getByTestId("corr-raw-most-row").first().locator("a"))
      .toHaveAttribute("href", /^\/stock\//);
    await expect(section.getByRole("link", { name: "How is this calculated?" }))
      .toHaveAttribute("href", "/about#correlation");
    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m11-correlations-${info.project.name}.png` });
  });

  test("share classes of one company are not compared", async ({ page }) => {
    await login(page, "/stock/BRK.B");
    const all = await page.getByTestId("correlations").locator("li a").allTextContents();
    expect(all).not.toContain("BRK.A");
    expect(all.length).toBeGreaterThan(0);
  });

  test("the methodology page explains it", async ({ page }) => {
    await login(page, "/about");
    await expect(page.getByTestId("about-correlation")).toContainText("With the market taken out");
  });
});
