import { type Page, expect, test } from "@playwright/test";
import { SITE_PASSWORD } from "./env";

async function login(page: Page, next = "/stock/KO") {
  await page.goto(next);
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Password").fill(SITE_PASSWORD);
  await page.getByRole("button", { name: "Enter" }).click();
  await page.waitForURL(`**${next}`);
}

test.describe("password gate", () => {
  for (const p of ["/", "/stock/KO", "/stock/NOPE", "/anything"]) {
    test(`${p} redirects to /login without the cookie`, async ({ page }) => {
      const res = await page.request.get(p, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      const location = new URL(res.headers().location!, "http://x");
      expect(location.pathname).toBe("/login");
      expect(location.searchParams.get("next")).toBe(p === "/" ? null : p);
    });
  }

  test("a forged cookie is rejected", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "sotd_session", value: "9999999999999.forged", url: baseURL! }]);
    await page.goto("/stock/KO");
    await expect(page).toHaveURL(/\/login/);
  });

  test("wrong password shows an error, right one lands on the page", async ({ page }) => {
    await page.goto("/login?next=/stock/KO");
    await page.getByLabel("Password").fill("wrong");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.locator("#login-error")).toHaveText("Wrong password.");
    await page.getByLabel("Password").fill(SITE_PASSWORD);
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page).toHaveURL(/\/stock\/KO$/);
    await expect(page.getByTestId("last-close")).toBeVisible();
    const cookie = (await page.context().cookies()).find((c) => c.name === "sotd_session");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("Lax");
  });

  test("the login page is never indexed", async ({ page }) => {
    const res = await page.request.get("/login");
    expect(res.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(await (await page.request.get("/robots.txt")).text()).toContain("Disallow: /");
  });
});

test.describe("KO page", () => {
  test.beforeEach(async ({ page }) => login(page));

  test("header and key stats", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The Coca-Cola Company");
    await expect(page.getByTestId("last-close")).toHaveText("$94.18");
    await expect(page.getByText("−1.05%").first()).toBeVisible();
    await expect(page.getByTestId("stat-volume")).toHaveText("15.1M");
    await expect(page.getByTestId("stat-52w-high")).toHaveText("$120.50");
    await expect(page.getByTestId("stat-52w-low")).toHaveText("$40.25");
    await expect(page.getByText("Consumer Staples").first()).toBeVisible();
  });

  test("all seven ranges", async ({ page }) => {
    const chart = page.getByTestId("price-chart");
    await expect(chart).toHaveAttribute("data-range", "1Y");
    const expected: Record<string, [string, number, number]> = {
      // label: granularity, min points, max points
      "1M": ["daily", 20, 24], "3M": ["daily", 62, 67], "6M": ["daily", 125, 132],
      YTD: ["daily", 235, 252], "1Y": ["daily", 250, 263], "5Y": ["daily", 1250, 1310],
      Max: ["weekly", 3385, 3392], // 3,123 stored weeks + ~265 rolled up from daily,
    };
    for (const [label, [granularity, min, max]] of Object.entries(expected)) {
      const button = page.getByRole("button", { name: label, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(chart).toHaveAttribute("data-granularity", granularity);
      const n = Number(await chart.getAttribute("data-points"));
      expect(n, label).toBeGreaterThanOrEqual(min);
      expect(n, label).toBeLessThanOrEqual(max);
      await expect(page.getByTestId("range-change")).toContainText("since");
    }
    await expect(page.getByTestId("range-change")).toContainText("since 5 Jan 1962");
  });

  test("chart draws and the data table matches", async ({ page }) => {
    await expect(page.locator("[data-testid=price-chart] canvas").first()).toBeVisible();
    await page.getByText("Data table", { exact: true }).click();
    await expect(page.getByRole("table", { name: /KO closing prices/ }).getByRole("row").nth(1)).toContainText("94.18");
  });

  test("screenshot", async ({ page }, info) => {
    await page.getByTestId("price-chart").locator("canvas").first().waitFor();
    await page.mouse.move(0, 0); // no crosshair in the picture
    await page.screenshot({ path: `e2e/screenshots/m3-ko-${info.project.name}.png`, fullPage: true });
  });
});

test.describe("routing", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("lower-case tickers redirect to the canonical URL", async ({ page }) => {
    await page.goto("/stock/ko");
    await expect(page).toHaveURL(/\/stock\/KO$/);
  });

  test("an old ticker redirects to the current one", async ({ page }) => {
    await page.goto("/stock/FB");
    await expect(page).toHaveURL(/\/stock\/META$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Example Platforms Inc.");
  });

  test("a delisted stock keeps its page with a banner", async ({ page }) => {
    await page.goto("/stock/OLDCO");
    await expect(page.getByText(/Delisted/).first()).toBeVisible();
    await expect(page.getByTestId("last-close")).toBeVisible();
  });

  test("unknown tickers are 404", async ({ page }) => {
    const res = await page.goto("/stock/ZZZZQ");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Stock not found" })).toBeVisible();
  });

  test("home goes to KO until milestone 5", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/stock\/KO$/);
  });
});
