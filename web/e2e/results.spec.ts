import { type Page, expect, test } from "@playwright/test";
import type postgres from "postgres";
import { login, withDb } from "./helpers";

// The results reveal (SPEC §5.11), on the seeded players and scores. Both screen sizes share the
// database, so each test holds a lock while it winds a player's results_seen_at back.

const card = (page: Page) => page.getByTestId("results");

async function withUnseen(email: string, since: string, fn: (seen: () => Promise<boolean>) => Promise<void>) {
  await withDb(async (db: postgres.Sql) => {
    await db`SELECT pg_advisory_lock(4343)`;
    const id = `fake:${email}`;
    await db`UPDATE app_users SET results_seen_at = ${since}::timestamptz WHERE user_id = ${id}`;
    await fn(async () => {
      const [r] = await db<{ left: number }[]>`
        SELECT count(*)::int AS left FROM pick_votes v JOIN pick_results r USING (pick_date, horizon_days)
        JOIN app_users u USING (user_id) WHERE u.user_id = ${id} AND r.resolved_at > u.results_seen_at`;
      return r.left === 0;
    });
    await db`UPDATE app_users SET results_seen_at = now() WHERE user_id = ${id}`;
  });
}

test.describe("results reveal", () => {
  test("a newly scored call shows once: the move, the verdict, the XP, the level and the place", async ({ page }, info) => {
    // Player 5 has one scored call: BRK.B up, worth 25 XP, from 135 XP to 160 (Market Rookie IV
    // starts at 150), which takes them past Lucky_7.
    await withUnseen("quiet@example.com", "2026-12-01", async (seen) => {
      // This browser last saw level 3: the card announces the new level, so the notice stays quiet.
      await page.addInitScript(() => {
        if (!localStorage.getItem("stockaday.level")) localStorage.setItem("stockaday.level", "3");
      });
      await login(page, "/", { as: "quiet@example.com" });
      const box = card(page);
      await expect(box.getByRole("heading", { name: "Your results are in" })).toBeVisible();
      await expect(box).toContainText("One of your calls has been scored.");
      const call = box.getByTestId("results-call");
      await expect(call).toHaveCount(1);
      await expect(call).toHaveAttribute("data-verdict", "right");
      await expect(call).toContainText("BRK.B");
      await expect(call).toContainText("Your 1-week call: Up");
      await expect(call).toContainText("+2.36%");
      await expect(call).toContainText(/\$[\d.,]+ to \$[\d.,]+/);
      await expect(call).not.toContainText("XP"); // said once, in the total under it
      await expect(call.getByTestId("results-line")).toBeVisible();
      await expect(box.getByTestId("results-xp")).toHaveText("+25 XP");
      await expect(box.getByTestId("results-level")).toContainText("Level up! You are now Market Rookie IV.");
      await expect(box.getByTestId("results-level")).toContainText("40 XP to level 5");
      await expect(box.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "20");
      await expect(box.getByTestId("results-rank")).toContainText(/Up 1 place since 15 Dec 2026/);
      await expect(box.getByTestId("results-rank")).toContainText(/#\d+ of \d+ by XP/);
      await page.screenshot({ path: `e2e/screenshots/results-${info.project.name}.png`, animations: "disabled" });

      // It is above the day's stock, and the bar ends where it says.
      const top = (await box.boundingBox())!;
      expect(top.y + top.height).toBeLessThan((await page.getByTestId("pick-banner").boundingBox())!.y + 1);
      const bar = box.getByRole("progressbar");
      await expect.poll(async () => {
        const [track, fill] = [(await bar.boundingBox())!, (await bar.locator("span").boundingBox())!];
        return Math.round((fill.width / track.width) * 100);
      }).toBe(20);

      // On screen for a few seconds: the account has seen it, and the card stays to be read.
      await expect.poll(seen, { timeout: 8000 }).toBe(true);
      await expect(box).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("stockaday.level"))).toBe("4");
      await expect(page.getByTestId("level-up")).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("pick-banner")).toBeVisible();
      await expect(card(page)).toHaveCount(0);
    });
  });

  test("several calls: the latest three, the rest counted, right and wrong alike", async ({ page }, info) => {
    await withUnseen("bear@example.com", "2025-01-01", async (seen) => {
      await login(page, "/", { as: "bear@example.com" });
      const box = card(page);
      await expect(box).toContainText("4 of your calls have been scored.");
      const calls = box.getByTestId("results-call");
      await expect(calls).toHaveCount(3);
      expect(await calls.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.verdict)))
        .toEqual(["right", "wrong", "wrong"]);
      await expect(calls.first()).toContainText("+25 XP");
      await expect(calls.nth(1)).toContainText("META");
      await expect(calls.nth(1)).toContainText("−3.12%");
      await expect(calls.nth(1)).not.toContainText("XP");
      await expect(calls.nth(2)).toContainText("Your 90-day call");
      await expect(box.getByTestId("results-rest")).toHaveText("And one more: it was right.");
      await expect(box.getByTestId("results-xp")).toHaveText("+50 XP");
      await expect(box).toContainText("2 of 4 right");
      // Nothing runs off the side.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `e2e/screenshots/results-many-${info.project.name}.png`, animations: "disabled" });

      // "Got it" puts it away at once, for good.
      await box.getByRole("button", { name: "Got it" }).click();
      await expect(card(page)).toHaveCount(0);
      await expect.poll(seen).toBe(true);
    });
  });

  test("a wrong call says so, without XP; reduced motion shows it all at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Lucky_7 since 15 Dec: only the BRK.B call, which was wrong.
    await withUnseen("lucky@example.com", "2026-12-15 12:00+00", async () => {
      await login(page, "/", { as: "lucky@example.com" });
      const box = card(page);
      await expect(box.getByTestId("results-call")).toHaveAttribute("data-verdict", "wrong");
      await expect(box.getByTestId("results-none")).toHaveText(
        "No extra XP this time. The 10 XP you got for each vote is yours to keep.");
      await expect(box.getByRole("progressbar")).toHaveCount(0);
      expect(await box.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
      // Leaving before it has been on screen for a few seconds keeps it for the next visit.
      await page.goto("/leaderboard");
      await page.goto("/");
      await expect(card(page)).toBeVisible();
    });
  });

  test("the calls are one tap away, and nobody else sees a card", async ({ page }) => {
    await withUnseen("quiet@example.com", "2026-12-01", async () => {
      await login(page, "/", { as: "quiet@example.com" });
      await card(page).getByRole("link", { name: "See all your calls" }).click();
      await expect(page).toHaveURL(/\/leaderboard#your-calls$/);
      await expect(page.locator("#your-calls")).toBeInViewport();
    });
    await page.request.post("/api/test/sign-out");
    await page.goto("/");
    await expect(page.getByTestId("pick-banner")).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test("once seen, the card stays when the page refreshes under it", async ({ page }) => {
    // A member: their tickers link to the stock pages, and the watchlist star refreshes the page.
    await withUnseen("lucky@example.com", "2026-12-01", async (seen) => {
      const id = "fake:lucky@example.com";
      await withDb((db) => db`UPDATE app_users SET premium_override = true WHERE user_id = ${id}`);
      try {
        await login(page, "/", { as: "lucky@example.com" });
        await expect(card(page).getByRole("link", { name: "META" })).toHaveAttribute("href", "/stock/META");
        await expect.poll(seen, { timeout: 8000 }).toBe(true);
        const star = page.getByTestId("watch-button");
        await star.click();
        // With the message beside the star, so a save that was refused says why.
        await expect(star.locator("..")).toHaveText(/^On your watchlist\s*Added /);
        await expect(star).toBeEnabled(); // saved, and the page refreshed
        await expect(card(page).getByTestId("results-call")).toHaveCount(2);
      } finally {
        await withDb((db) => db`DELETE FROM watchlist WHERE user_id = ${id}`);
        await withDb((db) => db`UPDATE app_users SET premium_override = false WHERE user_id = ${id}`);
      }
    });
  });
});
