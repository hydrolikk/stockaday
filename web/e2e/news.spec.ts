import { expect, test } from "@playwright/test";
import { dots, login, selectRange } from "./helpers";

// M7: red news dots (seeded fake headlines), grouped with the yellow filing dots.
test.describe("M7: news", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("red dots across the last year, with the legend", async ({ page }) => {
    const news = (await dots(page)).filter((d) => d.kind === "news");
    expect(news.flatMap((d) => d.times).sort()).toEqual([
      "2025-12-15", "2026-01-20", "2026-02-18", "2026-03-18", "2026-04-20", "2026-05-19",
      "2026-07-15", "2026-08-18", "2026-09-16", "2026-10-20", "2026-11-24",
    ]);
    const sep = news.find((d) => d.times.includes("2026-09-16"))!;
    expect(sep.count).toBe(5); // the daily cap
    await expect(page.getByTestId("news-legend")).toBeVisible();
    await expect(page.getByTestId("chart-legend")).toContainText("SEC filing");
  });

  test("a day with both colors: yellow above red, one popover with both", async ({ page }, info) => {
    await selectRange(page, "3M");
    await page.mouse.move(0, 0);
    const all = await dots(page);
    const red = all.find((d) => d.kind === "news" && d.times.includes("2026-11-24"))!;
    const yellow = all.find((d) => d.kind === "filing" && d.times.includes("2026-11-24"))!;
    expect(red && yellow).toBeTruthy();
    expect(Math.abs(red.x - yellow.x)).toBeLessThan(1);
    expect(yellow.y).toBeLessThan(red.y); // stacked, yellow above

    await page.getByTestId("price-chart").click({ position: { x: red.x, y: red.y } });
    const pop = page.getByTestId("event-popover");
    await expect(pop.getByRole("heading")).toContainText("24 Nov 2026 · 2 events");
    const items = pop.getByTestId("popover-item");
    await expect(items).toHaveCount(2);
    // Oldest first: the headline at the 4:00 PM close on 23 Nov, then the 8-K at 4:35 PM.
    await expect(items.nth(0)).toContainText("Example headline 11 about the beverage maker");
    await expect(items.nth(0)).toContainText("23 Nov 2026, 4:00 PM ET");
    await expect(items.nth(0).getByRole("link")).toHaveAttribute("href", "https://news.example.com/ko/11");
    await expect(items.nth(1)).toContainText("Directors or officers change");

    const path = `e2e/screenshots/m7-red-and-yellow-${info.project.name}.png`;
    if (info.project.name === "phone") {
      await page.screenshot({ path, animations: "disabled" }); // the bottom sheet
    } else {
      await page.getByTestId("price-chart").locator("xpath=../..").screenshot({ path, animations: "disabled" });
    }
  });

  test("headlines in the list, with their source; no article text", async ({ page }) => {
    const list = page.getByTestId("event-links");
    await expect(list).toContainText("and 15 news headlines (red dots)");
    const row = list.getByTestId("event-row").filter({ hasText: "Example headline 10" });
    await expect(row).toContainText("News");
    await expect(row).toContainText("Daily Ledger");
    await expect(row.getByRole("link")).toHaveAttribute("target", "_blank");
    // Headlines that don't name the company are folded under Related coverage, the last row.
    const related = list.getByTestId("related-news");
    await expect(related.locator("summary")).toHaveText("Related coverage (4)");
    await expect(list.getByTestId("event-year").first()).not.toContainText("Analysts weigh in");
    await expect(related.getByTestId("event-row").first()).toBeHidden();
    await related.locator("summary").click();
    await expect(related.getByTestId("event-row")).toHaveCount(4);
    await expect(related.getByTestId("event-row").first()).toContainText("Analysts weigh in on the bottler, part 4");
    // Still newest first: the 8-K filed after the close on 23 Nov (placed 24 Nov) leads.
    await expect(list.getByTestId("event-row").first()).toContainText("Directors or officers change");
  });
});
