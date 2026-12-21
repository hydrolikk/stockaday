import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { fakeCovers, login } from "./helpers";

// Sponsored cards (SPEC §5.13): fake tracking links from playwright.config.ts, never real ones.

async function todaysTicker(page: Page): Promise<string> {
  await page.goto("/");
  const t = await page.getByTestId("pick-banner").getAttribute("data-ticker");
  expect(t).toBeTruthy();
  return t!;
}

test.describe("sponsored cards", () => {
  test("a visitor sees one card under the stock's news and one after an article", async ({ page }, info) => {
    await login(page, "/", { as: null });
    await expect(page.getByTestId("sponsor")).toHaveCount(1);
    const ticker = await todaysTicker(page);
    await page.goto(`/stock/${ticker}`);
    const card = page.getByTestId("sponsor");
    await expect(card).toHaveCount(1);
    await expect(card).toHaveAttribute("data-sponsor", "seeking-alpha");
    await expect(card).toContainText("Sponsored · affiliate link");
    await expect(card).toContainText(`Go deeper on ${ticker} with Seeking Alpha Premium`);
    const link = card.getByRole("link", { name: /Try Premium/ });
    await expect(link).toHaveAttribute("href", `https://example.com/sa?symbol=${encodeURIComponent(ticker)}&aff=e2e`);
    await expect(link).toHaveAttribute("rel", "sponsored noopener");
    await expect(link).toHaveAttribute("target", "_blank");
    // It sits after the news and filings.
    const below = await page.evaluate(() => {
      const news = document.querySelector('[data-testid="event-links"]');
      const sponsor = document.querySelector('[data-testid="sponsor"]');
      return !!news && !!sponsor && !!(news.compareDocumentPosition(sponsor) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(below).toBe(true);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/sponsor-stock-${info.project.name}.png` });

    await page.goto("/blog/staples-steady-as-banks-wobble-2026-12-04");
    const blog = page.getByTestId("sponsor");
    await expect(blog).toHaveAttribute("data-sponsor", "simply-wall-st");
    await expect(blog.getByRole("link", { name: /See the reports/ })).toHaveAttribute("href", "https://example.com/sws?aff=e2e");
    await blog.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/sponsor-blog-${info.project.name}.png` });

    // None on the leaderboard or Lifestyle.
    await page.goto("/leaderboard");
    await expect(page.getByTestId("sponsor")).toHaveCount(0);
    await fakeCovers(page);
    await page.goto("/lifestyle");
    await expect(page.getByTestId("sponsor")).toHaveCount(0);
  });

  test("members see no card", async ({ page }) => {
    await login(page, "/stock/KO");
    await expect(page.getByTestId("price-chart")).toBeVisible();
    await expect(page.getByTestId("sponsor")).toHaveCount(0);
    await page.goto("/blog/staples-steady-as-banks-wobble-2026-12-04");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("sponsor")).toHaveCount(0);
  });

  test("the admin sees which links are set", async ({ page }) => {
    await login(page, "/admin/lifestyle", { as: ADMIN_EMAIL });
    await expect(page.getByTestId("sponsor-links")).toContainText("Seeking Alpha set · Simply Wall St set");
  });
});
