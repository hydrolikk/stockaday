import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// Color themes (SPEC §5.4): dark by default, light and Miami from the header's menu, remembered
// in this browser and applied before the first paint.

const bodyColor = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const headerColor = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.querySelector("header")!).backgroundColor);

test("dark by default; Miami and light are picked in the menu and remembered", async ({ page }, info) => {
  await login(page, "/stock/KO");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await bodyColor(page)).toBe("rgb(17, 17, 17)");
  expect(await headerColor(page)).toBe("rgb(25, 25, 25)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#191919");

  const button = page.getByTestId("menu-button");
  await button.click();
  const menu = page.getByRole("group", { name: "Color theme" });
  await expect(menu.getByRole("button", { name: /Dark/ })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: `e2e/screenshots/theme-menu-${info.project.name}.png` });
  await menu.getByRole("button", { name: "Miami" }).click();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "miami");
  // The page and header colours are the dark theme's own.
  expect(await bodyColor(page)).toBe("rgb(17, 17, 17)");
  expect(await headerColor(page)).toBe("rgb(25, 25, 25)");
  // The menu stays open to compare themes; Escape closes it.
  await expect(menu.getByRole("button", { name: "Miami" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#191919");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.getByTestId("price-chart")).toBeVisible();
  await page.screenshot({ path: `e2e/screenshots/theme-miami-${info.project.name}.png`, fullPage: true });
  // Small uppercase labels turn neon yellow in Miami.
  const yellow = "rgb(255, 212, 0)";
  await expect(page.getByText("What it does", { exact: true })).toHaveCSS("color", yellow);
  await page.goto("/");
  await expect(page.getByTestId("pick-banner").locator("p").first()).toHaveCSS("color", yellow);

  // Remembered: the next page starts in Miami, with no dark flash (set before React loads).
  await page.goto("/about");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "miami");
  expect(await bodyColor(page)).toBe("rgb(17, 17, 17)");

  await page.getByTestId("menu-button").click();
  await page.getByRole("group", { name: "Color theme" }).getByRole("button", { name: "Light" }).click();
  await page.goto("/stock/KO");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await bodyColor(page)).toBe("rgb(246, 246, 244)");
  await page.screenshot({ path: `e2e/screenshots/theme-light-${info.project.name}.png`, fullPage: true });
});

test("Escape closes the menu and keeps the theme", async ({ page }) => {
  await login(page, "/");
  await page.getByTestId("menu-button").click();
  await expect(page.getByRole("group", { name: "Color theme" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Color theme" })).toBeHidden();
  await expect(page.getByTestId("menu-button")).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
