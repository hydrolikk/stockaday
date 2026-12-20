import { expect, test } from "@playwright/test";
import { login, signInAs, withDb } from "./helpers";

// Private leaderboards (SPEC §5.11): a streamer makes one, invites a seeded player by name, a
// viewer joins through the link, members see the boards, others get a 404.

const fake = (email: string) => `fake:${email}`;

test.describe("private leaderboards", () => {
  test("create, invite by name, accept, join by link, see the scores, leave", async ({ page }, info) => {
    const p = info.project.name;
    const streamer = `streamer-${p}@example.com`;
    const fan = `fan-${p}@example.com`;
    const outsider = `outsider-${p}@example.com`;
    const boardName = `Stream ${p}`;
    await withDb((db) => db`DELETE FROM private_boards WHERE owner_id = ${fake(streamer)}`);
    page.on("dialog", (d) => d.accept());

    // The streamer creates the board.
    await login(page, "/account", { as: streamer });
    const section = page.getByTestId("private-boards");
    const create = section.getByTestId("create-board");
    await create.getByLabel("Create your private leaderboard").fill("Official picks");
    await create.getByRole("button", { name: "Create" }).click();
    await expect(create.getByRole("alert")).toHaveText("That name would pass for the site. Pick another.");
    await create.getByLabel("Create your private leaderboard").fill(boardName);
    await create.getByRole("button", { name: "Create" }).click();
    const owned = section.getByTestId("owned-board");
    await expect(owned).toContainText(boardName);
    await expect(owned).toContainText("1 of 500 members");
    const link = owned.getByTestId("join-link");
    await expect(link).toHaveValue(/\/leaderboard\/join\/[a-z2-9]{12}$/);
    const joinUrl = new URL(await link.inputValue()).pathname;

    // Invitations go to leaderboard names.
    const invite = owned.getByTestId("invite-form");
    const name = invite.getByLabel("Invite a player");
    await name.fill("Nobody Here");
    await invite.getByRole("button", { name: "Invite" }).click();
    await expect(invite.getByRole("alert")).toHaveText("No player has that leaderboard name.");
    await name.fill("Tin Oracle");
    await invite.getByRole("button", { name: "Invite" }).click();
    await expect(invite.getByRole("alert")).toHaveText("That player is a robot: robots can't join private leaderboards.");
    await name.fill("bull run");
    await invite.getByRole("button", { name: "Invite" }).click();
    await expect(invite.getByRole("status")).toHaveText("Invited bull run.");
    await expect(owned.getByTestId("pending-invites")).toContainText("Bull Run");
    await name.fill("Bull Run");
    await invite.getByRole("button", { name: "Invite" }).click();
    await expect(invite.getByRole("alert")).toHaveText("That player is already invited.");
    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ path: `e2e/screenshots/private-owner-${p}.png` });

    // The invited player accepts on their account page.
    await signInAs(page, "bull@example.com");
    await page.goto("/account");
    const inv = page.getByTestId("invites").getByTestId("board-invite").filter({ hasText: boardName });
    await expect(inv).toContainText(`by Player`);
    await inv.getByRole("button", { name: "Accept" }).click();
    const mine = page.getByTestId("joined-boards").getByTestId("joined-board").filter({ hasText: boardName });
    await expect(mine).toBeVisible();
    await expect(page.getByTestId("invites").getByTestId("board-invite").filter({ hasText: boardName })).toHaveCount(0);

    // The board's scores are on the leaderboard: only its members.
    await mine.getByRole("link", { name: boardName }).click();
    await expect(page).toHaveURL(/\/leaderboard\?b=\d+$/);
    const boardId = new URL(page.url()).searchParams.get("b")!;
    await expect(page.getByTestId("private-head")).toContainText(boardName);
    await expect(page.getByTestId("board-picker")).toHaveValue(boardId);
    await page.goto(`/leaderboard?s=all&b=${boardId}`);
    expect(await page.getByTestId("board-right").getByTestId("player-name").allTextContents()).toEqual(["Bull Run"]);
    await page.getByTestId("horizon-tabs").getByRole("link", { name: "XP" }).click();
    await expect(page).toHaveURL(new RegExp(`b=${boardId}`));
    // The owner has XP too, from the Named and Host achievements.
    await expect(page.getByTestId("board-xp").getByTestId("player-name")).toHaveText(["Bull Run", /^Player \d+$/]);
    await page.screenshot({ path: `e2e/screenshots/private-board-${p}.png`, fullPage: true });
    // Back to everyone.
    await page.getByTestId("board-picker").selectOption("everyone");
    await expect(page).not.toHaveURL(/b=/);
    await expect(page.getByTestId("private-head")).toHaveCount(0);

    // A viewer joins through the link, with one click.
    await signInAs(page, fan);
    await page.goto(joinUrl);
    await expect(page.getByTestId("join-page")).toContainText(boardName);
    await expect(page.getByTestId("join-page")).toContainText("2 of 500 members");
    await page.screenshot({ path: `e2e/screenshots/private-join-${p}.png` });
    await page.getByRole("button", { name: "Join this leaderboard" }).click();
    await expect(page).toHaveURL(new RegExp(`/leaderboard\\?b=${boardId}$`));
    await expect(page.getByTestId("private-head")).toContainText("3 members");

    // Anyone else gets a 404 for the board.
    await signInAs(page, outsider);
    const res = await page.goto(`/leaderboard?b=${boardId}`);
    expect(res?.status()).toBe(404);

    // The owner resets the link: the old one stops working.
    await signInAs(page, streamer);
    await page.goto("/account");
    await page.getByRole("button", { name: "Reset the link" }).click();
    await expect(page.getByTestId("join-link")).not.toHaveValue(new RegExp(`${joinUrl}$`));
    await page.goto(joinUrl);
    await expect(page.getByTestId("join-page")).toContainText("Link not valid");

    // Bull Run leaves; the owner removes the fan.
    await signInAs(page, "bull@example.com");
    await page.goto("/account");
    const row = page.getByTestId("joined-board").filter({ hasText: boardName });
    await row.getByRole("button", { name: "Leave" }).click();
    await expect(page.getByTestId("joined-board").filter({ hasText: boardName })).toHaveCount(0);
    await signInAs(page, streamer);
    await page.goto("/account");
    const members = page.getByTestId("members");
    await members.locator("summary").click();
    await expect(members.locator("li")).toHaveCount(2);
    await members.locator("li").filter({ hasNotText: "(you)" }).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByTestId("owned-board")).toContainText("1 of 500 members");
  });

  test("a player can be in 10 boards of others at most", async ({ page }, info) => {
    const p = info.project.name;
    const joiner = `joiner-${p}@example.com`;
    const owners = Array.from({ length: 11 }, (_, i) => `owner${i}-${p}@example.com`);
    const codes = owners.map((_, i) => `limit${p === "desktop" ? "d" : "p"}${String.fromCharCode(97 + i)}abcde`.slice(0, 12));
    await login(page, "/account", { as: joiner }); // creates the joiner's account
    await withDb(async (db) => {
      for (const [i, email] of owners.entries()) {
        await db`INSERT INTO app_users (user_id, email) VALUES (${fake(email)}, ${email}) ON CONFLICT DO NOTHING`;
        await db`DELETE FROM private_boards WHERE owner_id = ${fake(email)}`;
        const [b] = await db<{ id: string }[]>`
          INSERT INTO private_boards (owner_id, name, join_code) VALUES (${fake(email)}, ${`Board ${i}`}, ${codes[i]})
          RETURNING board_id::text AS id`;
        await db`INSERT INTO private_board_members (board_id, user_id) VALUES (${b.id}, ${fake(email)})`;
        if (i < 10) await db`INSERT INTO private_board_members (board_id, user_id) VALUES (${b.id}, ${fake(joiner)})`;
      }
    });
    await page.goto(`/leaderboard/join/${codes[10]}`);
    await page.getByRole("button", { name: "Join this leaderboard" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText("You are in 10 private leaderboards already. Leave one first.");
    await page.goto("/account");
    await expect(page.getByTestId("joined-boards")).toContainText("Leaderboards you are in (10 of 10)");
  });
});
