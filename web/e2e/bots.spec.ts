import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, withDb } from "./helpers";

// Robot players (SPEC §5.11): the seeded robot "Tin Oracle" is labelled wherever it shows.

test.describe("robot players", () => {
  test("the leaderboard explains robots and marks them", async ({ page }, info) => {
    await login(page, "/leaderboard?h=xp&s=all", { as: null });
    await expect(page.getByTestId("bot-note")).toContainText("Robot players vote at random");
    const board = page.getByTestId("board-xp");
    const bot = board.getByRole("row").filter({ hasText: "Tin Oracle" });
    await expect(bot.getByTestId("bot-icon")).toBeVisible();
    await expect(bot.getByTestId("bot-icon")).toHaveAttribute("title", "Robot player: votes at random");
    // People get no robot icon.
    await expect(board.getByRole("row").filter({ hasText: "Bull Run" }).getByTestId("bot-icon")).toHaveCount(0);
    await bot.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/leaderboard-bots-${info.project.name}.png`, fullPage: true });
  });

  test("a robot's profile says it is a robot", async ({ page }, info) => {
    const no = await withDb(async (db) => (await db<{ n: string }[]>`
      SELECT player_no::text AS n FROM app_users WHERE user_id = 'bot:001'`)[0].n);
    await login(page, `/player/${no}`, { as: null });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tin Oracle");
    await expect(page.getByTestId("bot-icon").first()).toBeVisible();
    await expect(page.getByTestId("bot-label")).toHaveText("Robot player: votes at random on most days.");
    await page.screenshot({ path: `e2e/screenshots/profile-bot-${info.project.name}.png`, fullPage: true });
  });

  test("the admin counts robots apart from accounts", async ({ page }) => {
    await login(page, "/admin", { as: ADMIN_EMAIL });
    await expect(page.getByTestId("admin-counts")).toContainText("Robot players");
    await page.goto("/admin?q=bots.invalid");
    await expect(page.getByTestId("user-link")).toHaveCount(0);
  });
});
