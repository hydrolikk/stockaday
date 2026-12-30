import { expect, type Locator, test } from "@playwright/test";
import { login, signInAs, withTodayPickLock } from "./helpers";

// Votes and the leaderboard (SPEC §5.11), on the fake players in seed.sql.

const today = () => new Date().toISOString().slice(0, 10); // pick dates are UTC dates

test.describe("votes and leaderboard", () => {
  test("visitors see Register to vote, not the buttons", async ({ page }, info) => {
    await login(page, "/", { as: null });
    const box = page.getByTestId("vote-box");
    await expect(box).toHaveAttribute("data-state", "visitor");
    await expect(box.getByRole("link", { name: "Register to vote" })).toHaveAttribute("href", "/auth/sign-up?next=/");
    await expect(box.getByRole("link", { name: "Log in" })).toBeVisible();
    await expect(box.getByRole("button")).toHaveCount(0);
    await expect(box).toContainText("+10 XP each, and up to +60 more when you are right.");
    await expect(page.getByRole("banner").getByRole("link", { name: "Leaderboard" })).toBeVisible();
    await box.scrollIntoViewIfNeeded();
    await box.screenshot({ path: `e2e/screenshots/vote-visitor-${info.project.name}.png` });
  });

  test("a signed-in user votes once per horizon: a check mark, then the call and the crowd", async ({ page }, info) => {
    const email = `voter-${info.project.name}@example.com`;
    await withTodayPickLock(async (db) => {
      // Today's row is stored by the nightly run; make sure it exists, and start with no vote.
      const [ko] = await db<{ id: number }[]>`SELECT security_id AS id FROM securities WHERE ticker = 'KO'`;
      await db`INSERT INTO stock_of_the_day (pick_date, security_id, method)
               VALUES (${today()}::date, ${ko.id}, 'manual') ON CONFLICT (pick_date) DO NOTHING`;
      await db`DELETE FROM pick_votes WHERE user_id = ${`fake:${email}`}`;
      // Today's pick (KO unless another was stored first) and the close its votes are scored against.
      const [ref] = await db<{ ticker: string; close: number }[]>`
        SELECT s.ticker, d.close FROM stock_of_the_day p JOIN securities s USING (security_id)
        JOIN daily_prices d ON d.security_id = p.security_id AND d.session_date < p.pick_date
        WHERE p.pick_date = ${today()}::date ORDER BY d.session_date DESC LIMIT 1`;

      await login(page, "/", { as: email });
      const box = page.getByTestId("vote-box");
      const week = page.getByTestId("vote-7");
      const long = page.getByTestId("vote-90");
      await expect(box).toHaveAttribute("data-state", "open");
      await expect(box.getByRole("heading", { name: "Up or down?" })).toBeVisible();
      // The close it is scored against, the time left, and what each call is worth.
      await expect(box.getByTestId("vote-reference")).toContainText(
        `Will ${ref.ticker} close above or below $${Number(ref.close).toFixed(2)}, its close on `);
      await expect(box.getByTestId("vote-closes")).toHaveText(/^Closes in (\d+ h \d+ min|\d+ min|under a minute)$/);
      await expect(week.getByRole("heading", { name: "1-week call" })).toBeVisible();
      await expect(long.getByRole("heading", { name: "90-day call" })).toBeVisible();
      await expect(week.getByTestId("vote-reward-7")).toHaveText("+10 XP · +25 if right");
      await expect(long.getByTestId("vote-reward-90")).toHaveText("+10 XP · +60 if right");
      // The two closes each call compares are behind a click.
      const dates = long.getByText(/The 90 days run from the last close before the pick day, \d+ \w+ \d{4}/);
      await expect(dates).toBeHidden();
      await long.getByText("When is it scored?").click();
      await expect(dates).toBeVisible();
      await long.getByText("When is it scored?").click();
      await expect(box).not.toContainText("From the close on");
      // The level line at the foot: a new player's, with no streak yet.
      const line = box.getByTestId("level-line");
      await expect(line).toContainText("Lv 1");
      await expect(line).toContainText("50 XP to level 2");
      await expect(line).toHaveAttribute("href", "/account#level");
      await expect(line.getByTestId("level-line-streak")).toHaveCount(0);
      // One box with nearly square corners; the panels in it are not boxes of their own.
      await expect(box).toHaveCSS("border-radius", "4px");
      for (const panel of [week, long]) {
        await expect(panel).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(panel).toHaveCSS("border-right-width", "0px");
      }
      // Two equal panels side by side on wide screens, one above the other on phones.
      const [a, b] = [(await week.boundingBox())!, (await long.boundingBox())!];
      if (info.project.name === "desktop") {
        expect(Math.abs(a.y - b.y)).toBeLessThan(1);
        expect(Math.abs(a.width - b.width)).toBeLessThan(1);
      } else {
        expect(b.y).toBeGreaterThan(a.y + a.height - 1);
      }
      expect((await week.getByRole("button", { name: "Up" }).boundingBox())!.height).toBeGreaterThanOrEqual(56);
      // Up and Down are drawn with the logo's candles, climbing or falling; no arrow characters.
      const heights = (mark: Locator) => mark.evaluate((svg) =>
        [...svg.querySelectorAll("g g")].map((g) => g.getBoundingClientRect())
          .sort((p, q) => p.left - q.left).map((r) => Math.round(r.height)));
      const climbs = async (mark: Locator) => {
        const [first, second, third, ...rest] = await heights(mark);
        expect(rest).toHaveLength(0);
        expect(Math.sign(second - first)).toBe(Math.sign(third - second));
        return third > first;
      };
      expect(await climbs(week.getByRole("button", { name: "Up", exact: true }).locator("svg"))).toBe(true);
      expect(await climbs(week.getByRole("button", { name: "Down", exact: true }).locator("svg"))).toBe(false);
      await expect(box).not.toContainText(/[▲▼]/);
      await box.scrollIntoViewIfNeeded();
      await box.screenshot({ path: `e2e/screenshots/vote-open-${info.project.name}.png` });

      // The week vote: a check mark, then the call, the crowd's bar and the XP; 90 days stays open.
      await week.getByRole("button", { name: "Up" }).click();
      await expect(week).toHaveAttribute("data-state", "confirm");
      await expect(week.getByRole("status")).toContainText("Vote counted: Up");
      await expect(week.getByTestId("vote-xp")).toHaveText("+10 XP");
      await page.waitForTimeout(700); // the check mark is drawn
      await box.screenshot({ path: `e2e/screenshots/vote-confirm-${info.project.name}.png` });
      await expect(week).toHaveAttribute("data-state", "voted");
      await expect(week).toContainText("You said Up");
      // The side is written in the colour it has in the bar, and nothing sits under the bar.
      const written = (panel: typeof week) => panel.locator("strong").evaluate((el) => getComputedStyle(el).color);
      const barHalf = (panel: typeof week, half: "first" | "last") =>
        panel.locator("[style*='--up'] > span")[half]().evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await written(week)).toBe(await barHalf(week, "first"));
      // Beside it, the same candles in a solid circle of that colour.
      const circle = (panel: typeof week) => panel.locator("span:has(> svg[data-call])");
      await expect(circle(week)).toHaveCSS("background-color", await written(week));
      expect(await climbs(circle(week).locator("svg"))).toBe(true);
      await expect(week.getByText("You", { exact: true })).toHaveCount(0);
      await expect(week.getByTestId("vote-earned-7")).toHaveText("+10 XP");
      // What being right adds is just under the XP earned; the dates and their reason are gone.
      // (Both measured in the same instant: the box is still easing to its new height.)
      await expect(week.getByText("+25 if right")).toBeVisible();
      const [earnedAt, moreAt] = await week.getByTestId("vote-earned-7").evaluate((el) =>
        [el, el.nextElementSibling!].map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
      expect(moreAt.top).toBeGreaterThanOrEqual(earnedAt.bottom);
      expect(moreAt.right).toBeCloseTo(earnedAt.right, 0);
      await expect(week).not.toContainText("When is it scored?");
      await expect(long).toContainText("When is it scored?"); // still there before the vote
      const split = page.getByTestId("vote-split-7");
      await expect(split).toHaveAttribute(
        "aria-label", /^The crowd: \d+% say up, \d+% say down, \d+ votes?\. You said up\.$/);
      await expect(line).toContainText("40 XP to level 2");
      await expect(line.getByTestId("level-line-streak")).toHaveText("1-day streak");
      await expect(split).toHaveText(/^\d+% Up\d+ votes?\d+% Down$/);
      await expect(long).toHaveAttribute("data-state", "open");
      await expect(box).toHaveAttribute("data-state", "open");
      await page.waitForTimeout(1100); // the bar settles
      await box.screenshot({ path: `e2e/screenshots/vote-half-${info.project.name}.png` });

      // The 90-day vote: then the box is the two calls and a link to all of the player's.
      await long.getByRole("button", { name: "Down" }).click();
      await expect(long).toHaveAttribute("data-state", "voted");
      await expect(long).toContainText("You said Down");
      expect(await written(long)).toBe(await barHalf(long, "last"));
      await expect(circle(long)).toHaveCSS("background-color", await written(long));
      expect(await climbs(circle(long).locator("svg"))).toBe(false);
      expect(await written(long)).not.toBe(await written(week));
      await expect(page.getByTestId("vote-split-90")).toHaveAttribute("aria-label", /You said down\.$/);
      await expect(box).toHaveAttribute("data-state", "voted");
      await expect(box.getByRole("heading", { level: 2 })).toHaveText(`Your calls on ${ref.ticker}`);
      await expect(box.getByTestId("vote-reference")).toHaveCount(0); // only the title and the link are left
      await expect(box.getByTestId("vote-closes")).toHaveCount(0);
      await expect(box.getByRole("button")).toHaveCount(0);
      await expect(box.getByRole("link", { name: "View my calls" })).toHaveAttribute("href", "/leaderboard#your-calls");
      await page.waitForTimeout(1100);
      // Compact: the title and the link share a line, and the panels hold no more than they need.
      const [titleAt, linkAt] = await Promise.all([box.getByRole("heading", { level: 2 }), box.getByRole("link", { name: "View my calls" })]
        .map(async (l) => (await l.boundingBox())!));
      expect(linkAt.y).toBeLessThan(titleAt.y + titleAt.height);
      for (const panel of [week, long]) expect((await panel.boundingBox())!.height).toBeLessThan(130);
      await box.screenshot({ path: `e2e/screenshots/vote-done-${info.project.name}.png` });

      // Already voted: the calls on load, and one stored vote per horizon.
      await page.reload();
      await expect(page.getByTestId("vote-box")).toHaveAttribute("data-state", "voted");
      const rows = await db<{ horizon_days: number; direction: string }[]>`
        SELECT horizon_days, direction FROM pick_votes
        WHERE user_id = ${`fake:${email}`} AND pick_date = ${today()}::date ORDER BY horizon_days`;
      expect(rows).toEqual([{ horizon_days: 7, direction: "up" }, { horizon_days: 90, direction: "down" }]);
    });
  });

  test("a player confirms their email in the vote box, then votes there", async ({ page }, info) => {
    const confirmed = `soon-${info.project.name}@example.com`;
    const unconfirmed = `unverified-voter-${info.project.name}@example.com`;
    await withTodayPickLock(async (db) => {
      const [ko] = await db<{ id: number }[]>`SELECT security_id AS id FROM securities WHERE ticker = 'KO'`;
      await db`INSERT INTO stock_of_the_day (pick_date, security_id, method)
               VALUES (${today()}::date, ${ko.id}, 'manual') ON CONFLICT (pick_date) DO NOTHING`;
      const ids = [`fake:${confirmed}`, `fake:${unconfirmed}`];
      await db`DELETE FROM pick_votes WHERE user_id = ANY(${ids})`;
      await login(page, "/", { as: unconfirmed });
      const box = page.getByTestId("vote-box");
      await expect(box).toHaveAttribute("data-state", "unconfirmed");
      await expect(box.getByRole("button", { name: "Up" })).toHaveCount(0);
      await expect(box.getByRole("button")).toHaveText(["Email me a code"]);
      await box.scrollIntoViewIfNeeded();
      await box.screenshot({ path: `e2e/screenshots/vote-unconfirmed-${info.project.name}.png` });

      // The buttons of a page that shows them are refused all the same.
      await signInAs(page, confirmed);
      await page.reload();
      await expect(box).toHaveAttribute("data-state", "open");
      await signInAs(page, unconfirmed);
      await page.getByTestId("vote-7").getByRole("button", { name: "Up" }).click();
      await expect(box.getByRole("alert")).toHaveText(/^Confirm your email address first/);
      expect(await db`SELECT 1 FROM pick_votes WHERE user_id = ANY(${ids})`).toHaveLength(0);

      // The code is asked for, corrected and accepted in the box, where the buttons then appear.
      await page.reload();
      await box.getByRole("button", { name: "Email me a code" }).click();
      const code = box.getByLabel(`Code sent to ${unconfirmed}`);
      await code.fill("111111");
      await box.getByRole("button", { name: "Confirm" }).click();
      await expect(box.getByRole("alert")).toHaveText(/That code is not right/);
      await expect(box).toHaveAttribute("data-state", "unconfirmed");
      await box.screenshot({ path: `e2e/screenshots/vote-code-${info.project.name}.png` });
      await code.fill("123456");
      await box.getByRole("button", { name: "Confirm" }).click();
      await expect(box).toHaveAttribute("data-state", "open");
      await expect(box.getByTestId("email-confirmed")).toBeVisible();
      await expect(page).toHaveURL(/\/$/);
      await box.screenshot({ path: `e2e/screenshots/vote-confirmed-${info.project.name}.png` });
      await page.getByTestId("vote-7").getByRole("button", { name: "Up" }).click();
      await expect(page.getByTestId("vote-7")).toHaveAttribute("data-state", "voted");
      await expect(box.getByTestId("email-confirmed")).toHaveCount(0);
      expect(await db`SELECT 1 FROM pick_votes WHERE user_id = ${`fake:${unconfirmed}`}`).toHaveLength(1);
    });
  });

  test("a page left open past midnight UTC stops taking votes on the old pick", async ({ page }, info) => {
    const email = `late-voter-${info.project.name}@example.com`;
    await withTodayPickLock(async (db) => {
      const [ko] = await db<{ id: number }[]>`SELECT security_id AS id FROM securities WHERE ticker = 'KO'`;
      await db`INSERT INTO stock_of_the_day (pick_date, security_id, method)
               VALUES (${today()}::date, ${ko.id}, 'manual') ON CONFLICT (pick_date) DO NOTHING`;
      await db`DELETE FROM pick_votes WHERE user_id = ${`fake:${email}`}`;
      await page.clock.install();
      await login(page, "/", { as: email });
      const box = page.getByTestId("vote-box");
      await expect(box).toHaveAttribute("data-state", "open");
      await page.clock.fastForward("24:00:00");
      await expect(box).toHaveAttribute("data-state", "ended");
      await expect(box.getByTestId("vote-closes")).toHaveText("Voting closed");
      await expect(box.getByTestId("vote-ended")).toContainText("Voting on this pick has closed.");
      for (const button of await box.getByRole("button").all()) await expect(button).toBeDisabled();
      const votes = await db`SELECT 1 FROM pick_votes WHERE user_id = ${`fake:${email}`}`;
      expect(votes).toHaveLength(0);
    });
  });

  test("the leaderboard ranks right guesses and accuracy", async ({ page }, info) => {
    await login(page, "/leaderboard?s=all"); // lifetime: the seeded votes go back to 2025
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
    const right = page.getByTestId("board-right");
    const names = (board: typeof right) => board.getByTestId("player-name").allTextContents();
    // Ties on right guesses go to the better accuracy: quiet (1/1), member (1/2), Lucky_7 (1/3).
    expect(await names(right)).toEqual(["Bull Run", "BearHug", "Player 5", "Player 1", "Lucky_7"]);
    await expect(right.locator("tbody tr").first()).toContainText("3/3");
    // Each name carries its level and title.
    await expect(right.getByTestId("level-badge").first()).toHaveText("Lv 19Equity Analyst IV");
    // The signed-in member's own row is marked.
    await expect(right.locator("tr[data-me]")).toContainText("Player 1");
    // Accuracy needs 3 scored votes in e2e (LEADERBOARD_MIN_VOTES).
    const accuracy = page.getByTestId("board-accuracy");
    expect(await names(accuracy)).toEqual(["Bull Run", "BearHug", "Lucky_7"]);
    await expect(accuracy.locator("tbody tr").nth(1)).toContainText("66.7%");

    const record = page.getByTestId("my-record");
    await expect(record).toContainText("Player 1");
    await expect(record.getByTestId("level-badge")).toHaveText("Lv 7Junior Analyst II");
    await expect(record.getByRole("link", { name: "Pick a leaderboard name" })).toHaveAttribute("href", "/account#leaderboard-name");
    const votes = page.getByTestId("my-votes").locator("tbody tr");
    await expect(votes).toHaveCount(5); // three week votes, two 90-day ones
    await expect(votes.filter({ hasText: "8 Dec 2026" })).toContainText("Wrong");
    await expect(votes.filter({ hasText: "2 Jun 2025" }).filter({ hasText: "90 days" })).toContainText("Right");
    await expect(votes.filter({ hasText: "10 Dec 2026" }).filter({ hasText: "90 days" })).toContainText("Scored after 9 Mar 2027");
    await page.screenshot({ path: `e2e/screenshots/leaderboard-${info.project.name}.png`, fullPage: true });

    // The 90-day board: its own scores (only the 2025 pick is scored), no one yet with 3.
    await page.getByTestId("horizon-tabs").getByRole("link", { name: "90 days" }).click();
    await expect(page).toHaveURL(/\/leaderboard\?h=90&s=all$/);
    await expect(page.getByTestId("horizon-tabs").getByRole("link", { name: "90 days" })).toHaveAttribute("aria-current", "page");
    // The pill has slid under the chosen tab.
    const tab90 = page.getByTestId("horizon-tabs").getByRole("link", { name: "90 days" });
    const pill = page.getByTestId("tab-pill");
    await expect.poll(async () => Math.abs((await pill.boundingBox())!.x - (await tab90.boundingBox())!.x)).toBeLessThan(1);
    expect(await names(page.getByTestId("board-right"))).toEqual(["Player 1", "Bull Run", "BearHug"]);
    await expect(page.getByTestId("board-right").locator("tbody tr").nth(2)).toContainText("0/1");
    await expect(page.getByTestId("board-accuracy")).toContainText("Nobody yet.");
    await expect(page.getByTestId("my-record")).toContainText("90-day votes");
    await page.screenshot({ path: `e2e/screenshots/leaderboard-90-${info.project.name}.png`, fullPage: true });

    // Open to visitors too, with a way in instead of a record.
    await signInAs(page, null);
    await page.reload();
    await expect(page.getByTestId("join").getByRole("link", { name: "Register" })).toBeVisible();
    await expect(page.getByTestId("board-right")).toContainText("Bull Run");
    await expect(page.locator("tr[data-me]")).toHaveCount(0);
  });

  test("the XP board ranks players by XP and shows the levels", async ({ page }, info) => {
    await login(page, "/leaderboard?h=xp&s=all");
    await expect(page.getByTestId("horizon-tabs").getByRole("link", { name: "XP" })).toHaveAttribute("aria-current", "page");
    const board = page.getByTestId("board-xp");
    // The seeded players, in order (players other tests create can sit between them).
    const seeded = ["Bull Run", "BearHug", "Player 1", "Lucky_7", "Player 5"];
    const names = (await board.getByTestId("player-name").allTextContents()).filter((n) => seeded.includes(n));
    expect(names).toEqual(["Bull Run", "BearHug", "Player 1", "Player 5", "Lucky_7"]);
    // Bull Run: 1,885 from votes and scores, 750 from 13 achievements.
    await expect(board.locator("tbody tr").first()).toContainText("2,635 XP");
    await expect(board.locator("tr[data-me]")).toContainText("360 XP");
    // No accuracy boards or vote list here.
    await expect(page.getByTestId("board-right")).toHaveCount(0);
    await expect(page.getByTestId("my-votes")).toHaveCount(0);

    // The member's level: 360 XP (135, and 225 from achievements) is Junior Analyst II (350 to
    // 450), with streaks from the job.
    const card = page.getByTestId("my-record").getByTestId("level-card");
    await expect(card).toHaveAttribute("data-level", "7");
    await expect(card).toContainText("Junior Analyst II");
    await expect(card).toContainText("90 XP to level 8");
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "10");
    await expect(card.getByTestId("daily-streak")).toHaveText("2 days");
    await expect(card.getByTestId("right-streak")).toHaveText("1");
    await expect(page.getByTestId("season-rank")).toHaveText(/^360 XP lifetime · #3 of \d+$/);

    const tiers = page.getByTestId("tier-list").locator("li");
    await expect(tiers).toHaveCount(9);
    await expect(tiers.first()).toHaveAttribute("data-state", "done");
    await expect(tiers.nth(1)).toHaveAttribute("data-state", "current");
    await expect(tiers.nth(2)).toHaveAttribute("data-state", "locked");
    await expect(tiers.last()).toContainText("Market Legend");
    await expect(tiers.last()).toContainText("50,000 XP");
    await expect(page.getByTestId("xp-rules")).toContainText("A 90-day call that was right");
    await expect(page.getByTestId("xp-rules")).toContainText("+25 easy, +75 medium, +200 hard, +500 super hard");
    await page.screenshot({ path: `e2e/screenshots/leaderboard-xp-${info.project.name}.png`, fullPage: true });

    // Visitors see the same board, and the tier list without a status.
    await signInAs(page, null);
    await page.reload();
    await expect(page.getByTestId("join")).toBeVisible();
    await expect(page.getByTestId("tier-list").locator("li").first()).toHaveAttribute("data-state", "plain");
  });

  test("each board is cut by season, the current quarter first", async ({ page }, info) => {
    await login(page, "/leaderboard");
    const now = new Date();
    const current = `${now.getUTCFullYear()}-q${Math.floor(now.getUTCMonth() / 3) + 1}`;
    const picker = page.getByTestId("season-picker");
    await expect(picker).toHaveValue(current);
    await expect(page.getByTestId("season-note")).toHaveText(/ left\.$/);

    // Q4 2026 holds the votes scored from 1 Oct to 31 Dec 2026: the Dec 8 and Dec 9 picks.
    await page.goto("/leaderboard?s=2026-q4");
    await expect(picker).toHaveValue("2026-q4");
    await expect(page.getByTestId("season-note")).toContainText("1 Oct 2026 to 31 Dec 2026.");
    const right = page.getByTestId("board-right");
    expect(await right.getByTestId("player-name").allTextContents())
      .toEqual(["Bull Run", "Player 5", "BearHug", "Lucky_7", "Player 1"]);
    await expect(right.locator("tbody tr").first()).toContainText("2/2");
    await expect(page.getByTestId("board-accuracy")).toContainText("Nobody yet."); // no one has 3 in Q4
    await expect(page.getByTestId("my-record")).toContainText("1-week votes, in Q4 2026");
    await page.screenshot({ path: `e2e/screenshots/leaderboard-season-${info.project.name}.png`, fullPage: true });

    // The tabs keep the season; Lifetime is one pick away.
    await page.getByTestId("horizon-tabs").getByRole("link", { name: "XP" }).click();
    await expect(page.getByTestId("horizon-tabs").getByRole("link", { name: "XP" })).toHaveAttribute("aria-current", "page");
    await expect(picker).toHaveValue("2026-q4");
    const xp = page.getByTestId("board-xp");
    // Achievements the seeded players earned before they gave XP count for no season.
    const seeded = ["Bull Run", "BearHug", "Lucky_7", "Player 5"];
    expect((await xp.getByTestId("player-name").allTextContents()).filter((n) => seeded.includes(n)))
      .toEqual(seeded);
    await expect(xp.locator("tbody tr").first()).toContainText("1,780 XP");
    // Levels stay lifetime: Bull Run's badge is still Equity Analyst IV.
    await expect(xp.getByTestId("level-badge").first()).toContainText("Equity Analyst IV");
    await expect(page.getByTestId("season-rank")).toHaveText(/^30 XP in Q4 2026 · #\d+ of \d+$/);

    await picker.selectOption("all");
    await expect(page).toHaveURL(/[?&]s=all/);
    await expect(xp.locator("tbody tr").first()).toContainText("2,635 XP");
    await expect(page.getByTestId("season-note")).toHaveText("All seasons since Q4 2026.");
  });

  test("the account page shows the level, and a new level is announced once", async ({ page }, info) => {
    await login(page, "/account");
    const card = page.getByTestId("level-card");
    await expect(card).toContainText("Junior Analyst II");
    await expect(card.getByRole("link", { name: "Levels and XP" })).toHaveAttribute("href", "/leaderboard?h=xp#levels");
    // The first visit only records the level; a lower level seen before brings the notice.
    await expect(page.getByTestId("level-up")).toHaveCount(0);
    await page.evaluate(() => localStorage.setItem("stockaday.level", "2"));
    await page.reload();
    await expect(page.getByTestId("level-up")).toContainText("You are now Junior Analyst II.");
    await page.getByTestId("level-up").evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await page.getByTestId("level-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/account-level-${info.project.name}.png` });
    await page.getByTestId("level-up").getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("level-up")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("level-card")).toBeVisible();
    await expect(page.getByTestId("level-up")).toHaveCount(0);
  });

  test("players pick a leaderboard name on the account page", async ({ page }, info) => {
    const email = `namer-${info.project.name}@example.com`;
    await login(page, "/account", { as: email });
    const form = page.getByTestId("nickname-form");
    const input = form.getByLabel("Leaderboard name");
    await expect(input).toHaveAttribute("placeholder", /^Player \d+$/);
    const save = form.getByRole("button", { name: "Save" });

    await input.fill("stock_a_day");
    await save.click();
    await expect(form.getByRole("alert")).toHaveText("That name is reserved. Pick another.");
    await input.fill("bull run"); // taken, whatever the case
    await save.click();
    await expect(form.getByRole("alert")).toHaveText("Another player has that name. Pick another.");
    await input.fill("x!");
    await save.click();
    await expect(form.getByRole("alert")).toHaveText("Use 3 to 20 characters.");

    const name = `Namer ${info.project.name}`;
    await input.fill(`  ${name} `);
    await save.click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
    await expect(input).toHaveValue(name);
    await form.scrollIntoViewIfNeeded();
    await form.screenshot({ path: `e2e/screenshots/nickname-${info.project.name}.png` });

    await page.goto("/leaderboard");
    await expect(page.getByTestId("my-record")).toContainText(name);
    await expect(page.getByTestId("my-record").getByRole("link", { name: "Change your leaderboard name" })).toBeVisible();
  });
});
