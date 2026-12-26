import { type Page, expect, test } from "@playwright/test";
import { login, signInAs, withDb } from "./helpers";

// Blocking a player (SPEC §5.11). Each project has its own players; the seeded Bull Run is blocked by
// a throwaway one, which changes nothing for anyone else.

const id = (email: string) => `fake:${email}`;

const player = (email: string, nickname: string) => withDb(async (db) => {
  await db`DELETE FROM app_users WHERE user_id = ${id(email)}`;
  const [u] = await db<{ n: string }[]>`
    INSERT INTO app_users (user_id, email, nickname) VALUES (${id(email)}, ${email}, ${nickname}) RETURNING player_no::text AS n`;
  return u.n;
});
const numberOf = (user: string) => withDb(async (db) => (await db<{ n: string }[]>`
  SELECT player_no::text AS n FROM app_users WHERE user_id = ${user}`)[0].n);

/** Each row of a board: rank and name. Other tests' players come and go below the XP board's top two. */
const rows = async (page: Page, board: string) => {
  const all = await page.getByTestId(board).locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => `${tr.querySelector("td")!.textContent} ${tr.querySelector("[data-testid='player-name']")!.textContent}`));
  return board === "board-xp" ? all.filter((r) => /^[12] /.test(r)) : all;
};

test("a blocked player leaves the leaderboards and their page, until unblocked", async ({ page }, info) => {
  const project = info.project.name;
  const me = `blocker-${project}@example.com`;
  await player(me, `Blocker ${project}`);
  const bull = await numberOf(id("bull@example.com"));
  const BOARDS = [["/leaderboard?s=all", "board-right"], ["/leaderboard?s=all", "board-accuracy"], ["/leaderboard?h=xp&s=all", "board-xp"]];
  const NOTE = "Players you blocked are not shown.";

  await login(page, `/player/${bull}`, { as: me });
  const before: string[][] = [];
  for (const [url, board] of BOARDS) {
    await page.goto(url);
    before.push(await rows(page, board));
    expect(before.at(-1)!.some((r) => r.endsWith(" Bull Run")), board).toBe(true);
    await expect(page.getByTestId(board)).not.toContainText(NOTE);
  }

  // Changing one's mind blocks nobody.
  await page.goto(`/player/${bull}`);
  await expect(page.getByTestId("head-to-head")).toBeVisible();
  await page.getByRole("button", { name: "Block this player" }).click();
  const form = page.getByTestId("block-form");
  await expect(form).toContainText("Block Bull Run?");
  await page.screenshot({ path: `e2e/screenshots/block-player-${project}.png` });
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toHaveCount(0);

  await page.getByRole("button", { name: "Block this player" }).click();
  await form.getByRole("button", { name: "Block", exact: true }).click();
  const blocked = page.getByTestId("blocked-player");
  await expect(blocked).toContainText("You blocked this player.");
  await expect(page.getByTestId("profile-head")).toHaveCount(0);
  await expect(page.getByTestId("profile-calls")).toHaveCount(0);
  await page.screenshot({ path: `e2e/screenshots/blocked-player-${project}.png` });

  // Their row is gone from every board; the others keep their rank.
  for (const [i, [url, board]] of BOARDS.entries()) {
    await page.goto(url);
    expect(await rows(page, board), board).toEqual(before[i].filter((r) => !r.endsWith(" Bull Run")));
    await expect(page.getByTestId(board)).toContainText(NOTE);
  }
  // Nobody else sees a difference, the blocked player included.
  await signInAs(page, "bull@example.com");
  await page.goto("/leaderboard?s=all");
  expect(await rows(page, "board-right")).toEqual(before[0]);

  // The account page has the list, and the way back.
  await signInAs(page, me);
  await page.goto("/account");
  const list = page.getByTestId("blocked-players");
  await expect(list.locator("li")).toHaveText([/^Bull Run/]);
  await list.scrollIntoViewIfNeeded();
  await list.screenshot({ path: `e2e/screenshots/blocked-list-${project}.png` });
  await list.getByRole("button", { name: "Unblock Bull Run" }).click();
  await expect(list).toHaveCount(0);
  await page.goto("/leaderboard?s=all");
  expect(await rows(page, "board-right")).toEqual(before[0]);

  // From their page too.
  await page.goto(`/player/${bull}`);
  await page.getByRole("button", { name: "Block this player" }).click();
  await form.getByRole("button", { name: "Block", exact: true }).click();
  await blocked.getByRole("button", { name: "Unblock" }).click();
  await expect(page.getByTestId("profile-head")).toBeVisible();
  await withDb((db) => db`DELETE FROM app_users WHERE user_id = ${id(me)}`);
});

test("a blocked player's invitations do not arrive, and they are out of the blocker's leaderboard", async ({ page }, info) => {
  const project = info.project.name;
  const [me, them] = [`owner-${project}@example.com`, `pest-${project}@example.com`];
  await player(me, `Owner ${project}`);
  await player(them, `Pest ${project}`); // no vote yet, so no profile: blocked from the invitation
  const code = (who: string) => `${who}${project === "desktop" ? "d" : "p"}abcdefghij`.slice(0, 12);
  await withDb(async (db) => {
    for (const [owner, name, join, guest] of [[me, `Mine ${project}`, code("m"), them], [them, `Theirs ${project}`, code("t"), null]] as const) {
      const [b] = await db<{ id: string }[]>`
        INSERT INTO private_boards (owner_id, name, join_code) VALUES (${id(owner)}, ${name}, ${join}) RETURNING board_id::text AS id`;
      await db`INSERT INTO private_board_members (board_id, user_id) VALUES (${b.id}, ${id(owner)})`;
      if (guest) await db`INSERT INTO private_board_members (board_id, user_id) VALUES (${b.id}, ${id(guest)})`;
      else await db`INSERT INTO private_board_invites (board_id, user_id) VALUES (${b.id}, ${id(me)})`;
    }
  });
  const invitation = page.getByTestId("board-invite");
  const owned = page.getByTestId("owned-board");
  let answer = false;
  page.on("dialog", (d) => (answer ? d.accept() : d.dismiss()));

  await login(page, "/notifications", { as: me });
  await expect(page.getByRole("main")).toContainText(`Pest ${project} invited you to Theirs ${project}`);
  await page.goto("/account");
  await expect(owned).toContainText("2 of 500 members");
  await expect(invitation).toContainText(`by Pest ${project}`);
  await page.getByTestId("private-boards").screenshot({ path: `e2e/screenshots/block-invitation-${project}.png` });
  await invitation.getByRole("button", { name: `Block Pest ${project}` }).click();
  await expect(invitation).toBeVisible(); // asked first, and answered no
  answer = true;
  await invitation.getByRole("button", { name: `Block Pest ${project}` }).click();
  await expect(invitation).toHaveCount(0);
  await expect(owned).toContainText("1 of 500 members");
  await expect(page.getByTestId("blocked-players").locator("li")).toHaveText([new RegExp(`^Pest ${project}`)]);
  await page.goto("/notifications");
  await expect(page.getByRole("main")).not.toContainText("Pest");

  // Inviting them says why not; their own board names nobody.
  await page.goto("/account");
  await owned.getByLabel("Invite a player").fill(`pest ${project}`);
  await owned.getByRole("button", { name: "Invite" }).click();
  await expect(owned.getByRole("alert")).toHaveText("You blocked that player. Unblock them first.");
  await page.goto(`/leaderboard/join/${code("t")}`);
  await expect(page.getByTestId("join-page")).toContainText("By a player you blocked");

  // To them the invitation still waits, and the join link does not say more than it must.
  await signInAs(page, them);
  await page.goto("/account");
  await expect(page.getByTestId("pending-invites")).toContainText(`Owner ${project}`);
  await expect(page.getByTestId("blocked-players")).toHaveCount(0);
  await page.goto(`/leaderboard/join/${code("m")}`);
  await page.getByRole("button", { name: "Join this leaderboard" }).click();
  await expect(page.getByTestId("join-page").getByRole("alert")).toHaveText("You can't join this private leaderboard.");

  // Unblocking brings the invitation back, not the place in the leaderboard.
  await signInAs(page, me);
  await page.goto("/account");
  await page.getByRole("button", { name: `Unblock Pest ${project}` }).click();
  await expect(invitation).toContainText(`by Pest ${project}`);
  await expect(owned).toContainText("1 of 500 members");

  // Blocks go with the account they are about.
  await invitation.getByRole("button", { name: `Block Pest ${project}` }).click();
  await expect(invitation).toHaveCount(0);
  const left = () => withDb(async (db) => (await db`SELECT 1 FROM player_blocks WHERE user_id = ${id(me)}`).length);
  expect(await left()).toBe(1);
  await withDb((db) => db`DELETE FROM app_users WHERE user_id = ${id(them)}`);
  expect(await left()).toBe(0);
  await withDb((db) => db`DELETE FROM app_users WHERE user_id = ${id(me)}`);
});

test("robots and yourself cannot be blocked; a player without a name can", async ({ page }) => {
  await login(page, `/player/${await numberOf("bot:001")}`, { as: "bear@example.com" });
  await expect(page.getByTestId("profile-name")).toBeVisible();
  await expect(page.getByTestId("block-player")).toHaveCount(0);
  await page.goto(`/player/${await numberOf(id("bear@example.com"))}`);
  await expect(page.getByTestId("own-note")).toBeVisible();
  await expect(page.getByTestId("block-player")).toHaveCount(0);
  const quiet = await numberOf(id("quiet@example.com"));
  await page.goto(`/player/${quiet}`);
  await expect(page.getByRole("button", { name: "Block this player" })).toBeVisible();
  await signInAs(page, null);
  await page.reload();
  await expect(page.getByRole("link", { name: "Log in to block this player" }))
    .toHaveAttribute("href", `/auth/sign-in?next=${encodeURIComponent(`/player/${quiet}`)}`);
});
