import { expect, test } from "@playwright/test";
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
    await expect(page.getByRole("banner").getByRole("link", { name: "Leaderboard" })).toBeVisible();
    await box.scrollIntoViewIfNeeded();
    await box.screenshot({ path: `e2e/screenshots/vote-visitor-${info.project.name}.png` });
  });

  test("a signed-in user votes once: a check mark, then one short line", async ({ page }, info) => {
    const email = `voter-${info.project.name}@example.com`;
    await withTodayPickLock(async (db) => {
      // Today's row is stored by the nightly run; make sure it exists, and start with no vote.
      const [ko] = await db<{ id: number }[]>`SELECT security_id AS id FROM securities WHERE ticker = 'KO'`;
      await db`INSERT INTO stock_of_the_day (pick_date, security_id, method)
               VALUES (${today()}::date, ${ko.id}, 'manual') ON CONFLICT (pick_date) DO NOTHING`;
      await db`DELETE FROM pick_votes WHERE user_id = ${`fake:${email}`}`;

      await login(page, "/", { as: email });
      const box = page.getByTestId("vote-box");
      await expect(box).toHaveAttribute("data-state", "open");
      await expect(box.getByRole("heading", { name: "Up or down in a week?" })).toBeVisible();
      await box.scrollIntoViewIfNeeded();
      await box.screenshot({ path: `e2e/screenshots/vote-open-${info.project.name}.png` });
      const before = (await box.boundingBox())!.height;

      await box.getByRole("button", { name: "Up" }).click();
      await expect(box).toHaveAttribute("data-state", "confirm");
      await expect(box.getByRole("status")).toHaveText("Vote counted: Up");
      await page.waitForTimeout(700); // the check mark is drawn
      await box.screenshot({ path: `e2e/screenshots/vote-confirm-${info.project.name}.png` });

      await expect(box).toHaveAttribute("data-state", "voted");
      await expect(box).toContainText("You voted Up");
      await expect(page.getByTestId("vote-split")).toHaveText(/ · \d+% say (up|down) \(\d+ votes?\)/);
      await expect(box.getByRole("link", { name: "Leaderboard" })).toHaveAttribute("href", "/leaderboard");
      await page.waitForTimeout(400); // the shrink animation
      const after = (await box.boundingBox())!.height;
      expect(after).toBeLessThan(before);
      await box.screenshot({ path: `e2e/screenshots/vote-done-${info.project.name}.png` });

      // Already voted: the short line on load, and one stored vote.
      await page.reload();
      await expect(page.getByTestId("vote-box")).toHaveAttribute("data-state", "voted");
      const rows = await db<{ direction: string }[]>`
        SELECT direction FROM pick_votes WHERE user_id = ${`fake:${email}`} AND pick_date = ${today()}::date`;
      expect(rows).toEqual([{ direction: "up" }]);
    });
  });

  test("the leaderboard ranks right guesses and accuracy", async ({ page }, info) => {
    await login(page, "/leaderboard");
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
    const right = page.getByTestId("board-right");
    const names = (board: typeof right) => board.locator("tbody tr td:nth-child(2)").allTextContents();
    // Ties on right guesses go to the better accuracy: quiet (1/1), member (1/2), Lucky_7 (1/3).
    expect(await names(right)).toEqual(["Bull Run", "BearHug", "Player 5", "Player 1", "Lucky_7"]);
    await expect(right.locator("tbody tr").first()).toContainText("3/3");
    // The signed-in member's own row is marked.
    await expect(right.locator("tr[data-me]")).toContainText("Player 1");
    // Accuracy needs 3 scored votes in e2e (LEADERBOARD_MIN_VOTES).
    const accuracy = page.getByTestId("board-accuracy");
    expect(await names(accuracy)).toEqual(["Bull Run", "BearHug", "Lucky_7"]);
    await expect(accuracy.locator("tbody tr").nth(1)).toContainText("66.7%");

    const record = page.getByTestId("my-record");
    await expect(record).toContainText("Player 1");
    await expect(record.getByRole("link", { name: "Pick a leaderboard name" })).toHaveAttribute("href", "/account#leaderboard-name");
    const votes = page.getByTestId("my-votes").locator("tbody tr");
    await expect(votes).toHaveCount(3);
    await expect(votes.filter({ hasText: "8 Dec 2026" })).toContainText("Wrong");
    await expect(votes.filter({ hasText: "2 Jun 2025" })).toContainText("Right");
    await expect(votes.filter({ hasText: "10 Dec 2026" })).toContainText("Scored after");
    await page.screenshot({ path: `e2e/screenshots/leaderboard-${info.project.name}.png`, fullPage: true });

    // Open to visitors too, with a way in instead of a record.
    await signInAs(page, null);
    await page.reload();
    await expect(page.getByTestId("join").getByRole("link", { name: "Register" })).toBeVisible();
    await expect(page.getByTestId("board-right")).toContainText("Bull Run");
    await expect(page.locator("tr[data-me]")).toHaveCount(0);
  });

  test("players pick a leaderboard name on the account page", async ({ page }, info) => {
    const email = `namer-${info.project.name}@example.com`;
    await login(page, "/account", { as: email });
    const form = page.getByTestId("nickname-form");
    const input = form.getByLabel("Leaderboard name");
    await expect(input).toHaveAttribute("placeholder", /^Player \d+$/);
    const save = form.getByRole("button", { name: "Save" });

    await input.fill("Admin");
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
