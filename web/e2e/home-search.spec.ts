import { execFileSync } from "node:child_process";
import path from "node:path";
import { type Page, expect, test } from "@playwright/test";
import { formatDate } from "../lib/format";
import { ownerUrl } from "./env";
import { login, withTodayPickLock } from "./helpers";

const today = () => new Date().toISOString().slice(0, 10); // pick dates are UTC dates
const root = path.resolve(__dirname, "../..");

function runPickJob() {
  execFileSync("uv", ["run", "--project", "jobs", "python", "-m", "jobs.pick"], {
    cwd: root, stdio: "pipe", env: { ...process.env, DATABASE_URL: ownerUrl() },
  });
}

test.describe("M5: stock of the day", () => {
  test.beforeEach(async ({ page }) => login(page, "/past-picks"));

  test("a missing row shows the fallback pick, and jobs.pick stores exactly that stock",
    async ({ page }, info) => {
      test.skip(info.project.name !== "desktop", "writes to the database: run once");
      // Holds the lock the vote tests take: they need today's row, which this test deletes.
      await withTodayPickLock(async (db) => {
        const date = today();
        await db`DELETE FROM pick_votes WHERE pick_date >= ${date}::date`;
        await db`DELETE FROM stock_of_the_day WHERE pick_date >= ${date}::date`;

        await page.goto("/");
        const banner = page.getByTestId("pick-banner");
        await expect(banner).toHaveAttribute("data-pick-stored", "false");
        await expect(banner).toHaveAttribute("data-pick-method", "fallback_hash");
        // Before the row is stored, the vote waits for it.
        await expect(page.getByTestId("vote-box")).toHaveAttribute("data-state", "closed");
        const shown = await banner.getAttribute("data-ticker");
        expect(shown).toMatch(/^[A-Z.]+$/);
        // Featured in the last year (seeded), so never today's pick.
        expect(["KO", "BRK.B", "META"]).not.toContain(shown);
        await expect(page.getByTestId("last-close")).toBeVisible();

        runPickJob();
        const rows = await db<{ pick_date: string; ticker: string; method: string }[]>`
          SELECT p.pick_date::text, s.ticker, p.method FROM stock_of_the_day p
          JOIN securities s USING (security_id) WHERE p.pick_date >= ${date}::date
          ORDER BY p.pick_date`;
        expect(rows[0]).toEqual({ pick_date: date, ticker: shown, method: "fallback_hash" });
        expect(rows[1].method).toBe("random");
        expect(rows[1].ticker).not.toBe(shown);

        await page.reload();
        await expect(banner).toHaveAttribute("data-pick-stored", "true");
        await expect(banner).toHaveAttribute("data-ticker", shown!);
        await expect(page.getByTestId("vote-box")).toHaveAttribute("data-state", /open|voted/);
      });
    });

  test("the homepage is the stock page with a dated banner", async ({ page }, info) => {
    await page.goto("/");
    const banner = page.getByTestId("pick-banner");
    await expect(banner).toContainText(`Stock of the day — ${formatDate(today())}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("price-chart")).toBeVisible();
    await expect(page.getByTestId("stat-market-cap")).toBeVisible();
    // The page is already the stock's page, and past picks are in the header: no links here.
    await expect(banner.getByRole("link")).toHaveCount(0);
    await page.getByTestId("price-chart").locator("canvas").first().waitFor();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `e2e/screenshots/m5-home-${info.project.name}.png` });
  });

  test("past picks: newest first, with the return since each pick", async ({ page }, info) => {
    await page.goto("/past-picks");
    const rows = page.getByTestId("past-pick");
    await expect(rows.first()).toHaveAttribute("data-date", today());
    await expect(rows.first()).toContainText("Today");
    const ko = page.locator('[data-testid="past-pick"][data-date="2026-12-10"]');
    await expect(ko).toContainText("KO");
    await expect(ko).toContainText("The Coca-Cola Company");
    // Close of 9 Dec (85.00) to the latest close (94.18).
    await expect(ko.getByTestId("pick-return")).toHaveText("+10.80%to 11 Dec 2026");
    const old = page.locator('[data-testid="past-pick"][data-date="2025-06-02"]');
    await expect(old).toContainText("Delisted");
    await expect(old.getByTestId("pick-return")).toContainText("+1.69%");
    const dates = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-date")));
    expect(dates).toEqual([...dates].sort().reverse());
    await old.getByRole("link", { name: "OLDCO" }).click();
    await expect(page).toHaveURL(/\/stock\/OLDCO$/);
    await expect(page.getByRole("note")).toContainText("Delisted on 30 Jun 2025");
    await page.goto("/past-picks");
    await page.screenshot({ path: `e2e/screenshots/m5-past-picks-${info.project.name}.png`, fullPage: true });
  });
});

/** The header's search box; on a phone, behind the magnifier. */
async function searchBox(page: Page) {
  const button = page.getByTestId("search-button");
  if (await button.isVisible() && (await button.getAttribute("aria-expanded")) === "false") await button.click();
  return page.getByRole("banner").getByRole("combobox", { name: "Search stocks" });
}

async function search(page: Page, q: string) {
  const box = await searchBox(page);
  await box.fill(q);
  const options = page.getByRole("banner").getByRole("option");
  await expect(options.first()).toBeVisible();
  return { box, options };
}

test.describe("M5: search", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("coca, KO and berk each have the expected top result", async ({ page }) => {
    let { options } = await search(page, "coca");
    await expect(options.first()).toContainText("KO");
    await expect(options.first()).toContainText("The Coca-Cola Company");
    await expect(options.nth(1)).toContainText("KOF");
    ({ options } = await search(page, "KO"));
    await expect(options.first()).toContainText("The Coca-Cola Company");
    ({ options } = await search(page, "berk"));
    await expect(options).toHaveCount(2);
    await expect(options.first()).toContainText("BRK.B");
  });

  test("the keyboard picks a result", async ({ page }) => {
    const { box, options } = await search(page, "berk");
    await expect(box).toHaveAttribute("aria-expanded", "true");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await box.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(box).toHaveAttribute("aria-activedescendant", (await options.nth(1).getAttribute("id"))!);
    await box.press("Enter");
    await expect(page).toHaveURL(/\/stock\/BRK\.A$/);
    // Emptied (on a phone, also closed again).
    await expect(page.getByTestId("header-search").locator("input")).toHaveValue("");
  });

  test("delisted stocks are found and flagged", async ({ page }) => {
    const { options } = await search(page, "old company");
    await expect(options.first()).toContainText("OLDCO");
    await expect(options.first()).toContainText("Delisted");
    await options.first().click();
    await expect(page).toHaveURL(/\/stock\/OLDCO$/);
    await expect(page.getByRole("note")).toContainText("Delisted on");
  });

  test("no match and Escape", async ({ page }) => {
    const box = await searchBox(page);
    await box.fill("zzzzqq");
    await expect(page.getByRole("banner").getByText("No NYSE stock matches “zzzzqq”.")).toBeVisible();
    await box.press("Escape");
    await expect(box).toHaveAttribute("aria-expanded", "false");
  });

  test("the API needs the password and returns 8 results at most", async ({ page, playwright, baseURL }) => {
    const anon = await playwright.request.newContext({ baseURL });
    const res = await anon.get("/api/search?q=ko");
    expect(res.status()).toBe(401);
    await anon.dispose();
    const ok = await page.request.get("/api/search?q=b");
    expect(ok.status()).toBe(200);
    const body = (await ok.json()) as { results: { ticker: string }[] };
    expect(body.results.length).toBeGreaterThan(0);
    expect(body.results.length).toBeLessThanOrEqual(8);
    expect(ok.headers()["cache-control"]).toContain("max-age=3600");
  });

  test("unknown tickers get a 404 page with search", async ({ page }) => {
    const res = await page.goto("/stock/ZZZZQ");
    expect(res?.status()).toBe(404);
    const box = page.getByRole("main").getByRole("combobox", { name: "Search for a stock" });
    await box.fill("coca");
    await expect(page.getByRole("main").getByRole("option").first()).toContainText("KO");
  });

  test("screenshot with the autocomplete open", async ({ page }, info) => {
    await page.getByTestId("price-chart").locator("canvas").first().waitFor();
    await page.mouse.move(0, 0); // no chart crosshair left over from the login click
    await search(page, "coca");
    await page.screenshot({ path: `e2e/screenshots/m5-search-${info.project.name}.png` });
  });
});
