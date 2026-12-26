import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs, withDb } from "./helpers";

// Reporting a player's name, and the word filter (SPEC §5.11). Each project has its own players;
// their one vote is on a pick that is not scored yet, so the seeded boards stay as they are.

const id = (email: string) => `fake:${email}`;

/** A player with a profile. Returns their number. */
const player = (email: string, nickname: string | null) => withDb(async (db) => {
  await db`DELETE FROM app_users WHERE user_id = ${id(email)}`;
  const [u] = await db<{ n: string }[]>`
    INSERT INTO app_users (user_id, email, name, nickname) VALUES (${id(email)}, ${email}, 'Someone', ${nickname})
    RETURNING player_no::text AS n`;
  await db`INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction) VALUES (${id(email)}, '2026-12-10', 90, 'up')`;
  return u.n;
});

test("a player reports a name, and the admin removes it for good", async ({ page }, info) => {
  const project = info.project.name;
  const [them, reporter, second] = ["reported", "reporter", "second-reporter"].map((n) => `${n}-${project}@example.com`);
  const name = `Real CEO ${project}`;
  const no = await player(them, name);
  await player(second, `Second ${project}`);
  await withDb((db) => db`INSERT INTO name_reports (user_id, reporter_id, name, reason)
                          VALUES (${id(them)}, ${id(second)}, ${name}, 'offensive')`);

  // A visitor is asked to log in, and comes back to the same page.
  await login(page, `/player/${no}`, { as: null });
  await expect(page.getByRole("link", { name: "Log in to report or block this player" }))
    .toHaveAttribute("href", `/auth/sign-in?next=${encodeURIComponent(`/player/${no}`)}`);

  // Changing one's mind sends nothing.
  await signInAs(page, reporter);
  await page.goto(`/player/${no}`);
  await page.getByRole("button", { name: "Report this name" }).click();
  await page.getByTestId("report-form").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("report-form")).toHaveCount(0);

  await page.getByRole("button", { name: "Report this name" }).click();
  await expect(page.getByTestId("report-form")).toContainText(`What is wrong with the name “${name}”?`);
  await page.screenshot({ path: `e2e/screenshots/name-report-${project}.png` });
  await page.getByRole("button", { name: "It pretends to be someone else" }).click();
  await expect(page.getByTestId("report-name")).toHaveText("Thanks. We will look at this name.");
  await page.reload();
  await expect(page.getByTestId("report-name")).toHaveText("You reported this name.");

  // The admin sees both reports, and removes the name.
  await signInAs(page, ADMIN_EMAIL);
  await page.goto("/admin");
  const row = page.getByTestId("reported-name").filter({ hasText: name });
  await expect(row).toContainText("Offensive, and pretends to be someone else · 2 reports");
  await expect(row.getByRole("link", { name })).toHaveAttribute("href", `/admin/users/${encodeURIComponent(id(them))}`);
  await expect(row).toContainText(`Second ${project}`);
  await page.getByTestId("reported-names").screenshot({ path: `e2e/screenshots/name-reports-admin-${project}.png` });
  await row.getByRole("button", { name: `Remove the name ${name}` }).click();
  await expect(row).toHaveCount(0);

  // They show as their number, which nobody can report, and cannot take the name back.
  await page.goto(`/player/${no}`);
  await expect(page.getByTestId("profile-name")).toHaveText(`Player ${no}`);
  await expect(page.getByTestId("report-name")).toHaveCount(0);
  await signInAs(page, them);
  await page.goto("/account");
  const form = page.getByTestId("nickname-form");
  await form.getByLabel("Leaderboard name").fill(name.toLowerCase());
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText("That name was removed after a report. Pick another.");

  // Reports go with the account that made them, or that they are about.
  const left = () => withDb(async (db) => (await db`SELECT 1 FROM name_reports WHERE user_id = ${id(them)}`).length);
  expect(await left()).toBe(2);
  await withDb((db) => db`DELETE FROM app_users WHERE user_id = ${id(second)}`);
  expect(await left()).toBe(1);
  await withDb((db) => db`DELETE FROM app_users WHERE user_id IN ${db([id(them), id(reporter)])}`);
  expect(await left()).toBe(0);
});

test("the admin keeps a name, dismisses an old one, and may give a removed name back", async ({ page }, info) => {
  const project = info.project.name;
  const [kept, changed, fan] = ["kept", "changed", "fan"].map((n) => `${n}-${project}@example.com`);
  const [good, old, now] = [`Good Bull ${project}`, `Old Bear ${project}`, `New Bear ${project}`];
  const no = await player(kept, good);
  await player(changed, now);
  await player(fan, null);
  await withDb((db) => db`INSERT INTO name_reports (user_id, reporter_id, name, reason) VALUES
    (${id(kept)}, ${id(fan)}, ${good}, 'offensive'), (${id(changed)}, ${id(fan)}, ${old}, 'offensive')`);

  await login(page, "/admin", { as: ADMIN_EMAIL });
  const row = (name: string) => page.getByTestId("reported-name").filter({ hasText: name });
  await expect(row(old)).toContainText(`They have changed it since: they now show as ${now}.`);
  await expect(row(old).getByRole("button")).toHaveCount(1);
  await row(old).getByRole("button", { name: "Dismiss" }).click();
  await expect(row(old)).toHaveCount(0);
  await row(good).getByRole("button", { name: `Keep the name ${good}` }).click();
  await expect(row(good)).toHaveCount(0);
  await page.goto(`/player/${no}`);
  await expect(page.getByTestId("profile-name")).toHaveText(good);

  // Clearing a reported name on the user's own page settles its reports too; setting it again undoes that.
  const outcome = () => withDb(async (db) => (await db<{ outcome: string }[]>`
    SELECT outcome FROM name_reports WHERE user_id = ${id(kept)}`)[0].outcome);
  await withDb((db) => db`UPDATE name_reports SET outcome = NULL, decided_at = NULL WHERE user_id = ${id(kept)}`);
  await page.goto(`/admin/users/${encodeURIComponent(id(kept))}`);
  const rename = page.getByTestId("rename-form");
  await rename.getByRole("textbox").fill("");
  await rename.getByRole("button").click();
  await expect(rename.getByRole("status")).toHaveText("Name cleared.");
  expect(await outcome()).toBe("removed");
  await rename.getByRole("textbox").fill(good);
  await rename.getByRole("button").click();
  await expect(rename.getByRole("status")).toHaveText(`Name set to ${good}.`);
  expect(await outcome()).toBe("kept");
  await withDb((db) => db`DELETE FROM app_users WHERE user_id IN ${db([id(kept), id(changed), id(fan)])}`);
});

test("robots, players without a name and yourself have nothing to report", async ({ page }) => {
  const no = (user: string) => withDb(async (db) => (await db<{ n: string }[]>`
    SELECT player_no::text AS n FROM app_users WHERE user_id = ${user}`)[0].n);
  await login(page, `/player/${await no(id("bull@example.com"))}`, { as: "bear@example.com" });
  await expect(page.getByRole("button", { name: "Report this name" })).toBeVisible();
  for (const user of ["bot:001", id("quiet@example.com"), id("bear@example.com")]) {
    await page.goto(`/player/${await no(user)}`);
    await expect(page.getByTestId("profile-name")).toBeVisible();
    await expect(page.getByTestId("report-name"), user).toHaveCount(0);
  }
});

test("names with an offensive word are refused", async ({ page }, info) => {
  await login(page, "/account", { as: `filtered-${info.project.name}@example.com` });
  const refused = "That name has a word we don't allow. Pick another.";
  const form = page.getByTestId("nickname-form");
  await form.getByLabel("Leaderboard name").fill("Sh1t Poster");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText(refused);

  const create = page.getByTestId("create-board");
  await create.getByLabel("Create your private leaderboard").fill("The B1tch Board");
  await create.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(refused)).toHaveCount(2);
});
