import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// The logo (SPEC §5.4): the mark and the "stockaday." wordmark at the top left, leading to today's stock.

test("the logo leads to today's stock and follows the theme", async ({ page }, info) => {
  await login(page, "/stock/KO");
  const logo = page.getByTestId("logo");
  await expect(logo).toHaveAccessibleName("Stock A Day: today's stock");
  await expect(logo.locator("svg")).toBeVisible();
  await expect(page).toHaveTitle(/Stock A Day/);

  for (const theme of ["dark", "light", "miami"] as const) {
    await page.evaluate((t) => localStorage.setItem("stockaday.theme", t), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.locator("header").screenshot({ path: `e2e/screenshots/logo-${theme}-${info.project.name}.png` });
  }

  await logo.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(/Stock of the day/i).first()).toBeVisible();
});

test("the browser-tab and home-screen icons are served", async ({ request }) => {
  const svg = await request.get("/icon.svg");
  expect(svg.status()).toBe(200);
  expect(svg.headers()["content-type"]).toContain("image/svg+xml");
  expect((await request.get("/apple-icon.png")).status()).toBe(200);
  expect((await request.get("/favicon.ico")).status()).toBe(200);
});
