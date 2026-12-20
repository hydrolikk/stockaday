import { expect, test } from "@playwright/test";
import { login, withDb, withTodayPickLock } from "./helpers";

// Public player profiles (SPEC §5.11), on the fake players in seed.sql.

const today = () => new Date().toISOString().slice(0, 10); // pick dates are UTC dates
const playerNo = (email: string) =>
  withDb(async (db) => (await db<{ n: string }[]>`
    SELECT player_no::text AS n FROM app_users WHERE user_id = ${`fake:${email}`}`)[0].n);

test.describe("player profiles", () => {
  test("a name on the board opens that player's profile", async ({ page }, info) => {
    await login(page, "/leaderboard?s=all", { as: null });
    const bull = await playerNo("bull@example.com");
    const link = page.getByTestId("board-right").getByRole("link", { name: "Bull Run" });
    await expect(link).toHaveAttribute("href", `/player/${bull}`);
    await link.click();
    await page.waitForURL(`**/player/${bull}`);

    await expect(page.getByTestId("profile-name")).toHaveText("Bull Run");
    await expect(page.getByTestId("profile-head")).toContainText("Level 19 · Equity Analyst IV");
    await expect(page.getByTestId("profile-head")).toContainText("Player since November 2026");
    await expect(page.getByTestId("own-note")).toHaveCount(0);
    await expect(page.getByTestId("head-to-head")).toHaveCount(0); // visitors have no record to compare

    const record = page.getByTestId("profile-record");
    await expect(record.getByRole("row", { name: /1 week/ })).toContainText("3/3");
    await expect(record.getByRole("row", { name: /90 days/ })).toContainText("1/1");
    await expect(page.getByTestId("profile-ranks").getByRole("row", { name: /XP/ })).toContainText("#1");
    await expect(page.getByTestId("up-share")).toHaveText("50%");
    // Only Industrials (OLDCO, both horizons) reaches PROFILE_SECTOR_MIN=2 in e2e.
    await expect(page.getByTestId("sectors")).toContainText("Industrials");
    await expect(page.getByTestId("sectors")).not.toContainText("Financials");
    await expect(page.getByTestId("profile-calls").getByRole("row")).toHaveCount(5); // header + 4 calls
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.screenshot({ path: `e2e/screenshots/profile-${info.project.name}.png`, fullPage: true });
  });

  test("signed in: your own name goes to your account, others' profiles compare you", async ({ page }, info) => {
    await login(page, "/leaderboard?s=all");
    const mine = page.getByTestId("board-right").locator("tr[data-me]").getByTestId("player-name");
    await expect(mine).toHaveAttribute("href", "/account");

    await page.goto(`/player/${await playerNo("bull@example.com")}`);
    // The member and Bull Run both called 2025-06-02 (both horizons) and 2026-12-08.
    const h2h = page.getByTestId("head-to-head");
    await expect(h2h).toContainText("You and Bull Run");
    await expect(h2h).toContainText("Same picks3");
    await expect(h2h).toContainText("You agreed67%");
    await expect(h2h).toContainText("You were right2/3");
    await expect(h2h).toContainText("Bull Run was right3/3");
    await h2h.screenshot({ path: `e2e/screenshots/profile-h2h-${info.project.name}.png` });

    await page.goto(`/player/${await playerNo("member@example.com")}`);
    await expect(page.getByTestId("own-note")).toContainText("This is how other players see you");
    await expect(page.getByTestId("head-to-head")).toHaveCount(0);
  });

  test("a call on today's pick stays hidden until the day is over", async ({ page }, info) => {
    const email = `profile-${info.project.name}@example.com`;
    await login(page, "/account", { as: email }); // creates the account
    const no = await playerNo(email);
    await withTodayPickLock(async (db) => {
      const [ko] = await db<{ id: number }[]>`SELECT security_id AS id FROM securities WHERE ticker = 'KO'`;
      await db`INSERT INTO stock_of_the_day (pick_date, security_id, method)
               VALUES (${today()}::date, ${ko.id}, 'manual') ON CONFLICT (pick_date) DO NOTHING`;
      await db`DELETE FROM pick_votes WHERE user_id = ${`fake:${email}`}`;
      await db`INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)
               VALUES (${`fake:${email}`}, ${today()}::date, 7, 'up')`;
    });
    // Only today's call: no profile yet.
    expect((await page.goto(`/player/${no}`))!.status()).toBe(404);

    // A call on an earlier pick that is not scored yet, so the boards the other tests read stay as seeded.
    await withDb((db) => db`INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)
                            VALUES (${`fake:${email}`}, '2026-12-10', 90, 'down')`);
    await page.goto(`/player/${no}`);
    const calls = page.getByTestId("profile-calls");
    await expect(calls.getByRole("row")).toHaveCount(2);
    await expect(calls).toContainText("▼ Down");
    await expect(calls).not.toContainText("▲ Up");
  });

  test("unknown players are not found", async ({ page }) => {
    await login(page, "/leaderboard", { as: null });
    expect((await page.goto("/player/999999"))!.status()).toBe(404);
    expect((await page.goto("/player/abc"))!.status()).toBe(404);
  });
});
