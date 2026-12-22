import { expect, test } from "@playwright/test";
import { login, withDb } from "./helpers";

// Achievements (SPEC §5.11), on the fake players in seed.sql.

test.describe("achievements", () => {
  test("the account page lists every achievement and announces a new one once", async ({ page }, info) => {
    const email = `achiever-${info.project.name}@example.com`;
    await withDb((db) => db`DELETE FROM pick_votes WHERE user_id = ${`fake:${email}`}`);
    await login(page, "/account", { as: email }); // creates the account; this visit records what is earned
    const section = page.locator("#achievements");
    await expect(page.getByTestId("achievement-count")).toContainText("0 of 36 earned");
    const first = section.locator('[data-code="first-call"]');
    await expect(first).toContainText("First Call");
    await expect(first).toContainText("Easy · 25 XP · locked");
    await expect(first).toContainText("0 of 1 vote");
    await expect(section.locator('[data-code="committed"]')).toContainText("0 of 100 votes");
    await expect(page.getByTestId("achievement-unlocked")).toHaveCount(0);

    // A vote on an earlier pick that is not scored yet, so the boards other tests read stay as seeded.
    await withDb((db) => db`INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)
                            VALUES (${`fake:${email}`}, '2026-12-10', 90, 'up')`);
    await page.reload();
    const notice = page.getByTestId("achievement-unlocked");
    await expect(notice).toContainText("Achievement unlocked!");
    await expect(notice).toContainText("First Call");
    await expect(first).toHaveAttribute("data-earned", "true");
    await expect(page.getByTestId("achievement-count")).toContainText("1 of 36 earned");
    await expect(section.locator('[data-code="regular"]')).toContainText("1 of 10 votes");
    // Each shows its badge picture: in colour once earned, in grey while locked. The notice shows it too.
    const badge = first.getByTestId("achievement-badge");
    await expect(badge).toHaveAttribute("src", "/achievements/first-call.webp");
    await expect.poll(() => badge.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(192);
    expect(await badge.evaluate((img) => getComputedStyle(img).filter)).toBe("none");
    const locked = section.locator('[data-code="regular"]').getByTestId("achievement-badge");
    expect(await locked.evaluate((img) => getComputedStyle(img).filter)).toBe("grayscale(1)");
    await expect(notice.getByTestId("achievement-badge")).toHaveAttribute("src", "/achievements/first-call.webp");
    await expect.poll(() => notice.getByTestId("achievement-badge")
      .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(192);
    await page.waitForTimeout(1200); // the notice's entrance
    await notice.screenshot({ path: `e2e/screenshots/achievements-unlocked-${info.project.name}.png` });
    await notice.getByRole("button", { name: "Close" }).click();
    await section.screenshot({ path: `e2e/screenshots/achievements-account-${info.project.name}.png` });

    await page.reload();
    await expect(page.getByTestId("achievement-unlocked")).toHaveCount(0); // once only
  });

  test("a profile shows only the achievements earned", async ({ page }, info) => {
    const no = await withDb(async (db) => (await db<{ n: string }[]>`
      SELECT player_no::text AS n FROM app_users WHERE user_id = 'fake:bull@example.com'`)[0].n);
    await login(page, `/player/${no}`, { as: null });
    const card = page.getByTestId("profile-achievements");
    // Bull Run: votes on both horizons of one pick, a 60-day best streak, 3 right in a row,
    // a right 90-day call, a right call on a big company, a name, a Twitch channel and 1,885 XP.
    await expect(card.getByTestId("achievement-count")).toHaveText("13 of 36 earned.");
    const codes = await card.getByTestId("achievement").evaluateAll((els) => els.map((e) => e.getAttribute("data-code")));
    expect(codes).toEqual([
      "first-call", "both-ways", "warm-up", "week-strong", "month-strong", "on-the-board", "hat-trick",
      "long-view", "fortune", "promoted", "analyst", "named", "streamer",
    ]);
    await expect(card).not.toContainText("locked");
    // Every badge shown has loaded.
    const badges = card.getByTestId("achievement-badge");
    await badges.last().scrollIntoViewIfNeeded();
    await expect.poll(() => badges.evaluateAll((imgs: HTMLImageElement[]) => imgs.filter((i) => i.complete && i.naturalWidth === 192).length))
      .toBe(13);
    await card.screenshot({ path: `e2e/screenshots/achievements-profile-${info.project.name}.png` });
  });
});
