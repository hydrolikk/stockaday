import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs, withDb } from "./helpers";

// The admin's tools for one user (SPEC §5.6), on a throwaway account per project. Its level is
// raised only while it is suspended, so it never shows on the shared XP board.

test("an admin renames, titles, signs out, suspends, levels and deletes a user", async ({ page, browser }, info) => {
  const email = `managed-${info.project.name}@example.com`;
  const nick = info.project.name === "phone" ? "Managed_P" : "Managed_D";
  await withDb((db) => db`DELETE FROM app_users WHERE user_id = ${`fake:${email}`}`);

  // The user signs in once, which creates the account.
  const ctx = await browser.newContext();
  const them = await ctx.newPage();
  await login(them, "/account", { as: email });

  await login(page, `/admin?q=${encodeURIComponent(email)}`, { as: ADMIN_EMAIL });
  await page.getByTestId("user-link").filter({ hasText: email }).click();
  await page.waitForURL(/\/admin\/users\//);
  await expect(page.getByTestId("user-facts")).toContainText("Type");
  await expect(page.getByTestId("user-facts")).toContainText("Free");

  await page.getByTestId("rename-form").getByRole("textbox").fill(nick);
  await page.getByTestId("rename-form").getByRole("button").click();
  await expect(page.getByTestId("rename-form").getByRole("status")).toHaveText(`Name set to ${nick}.`);
  await expect(page.getByTestId("admin-user-name")).toHaveText(nick);
  await page.getByTestId("title-form").getByRole("textbox").fill("Market Wizard");
  await page.getByTestId("title-form").getByRole("button").click();
  await expect(page.getByTestId("title-form").getByRole("status")).toHaveText("Title set to Market Wizard.");
  await page.getByTestId("free-access").click();
  await expect(page.getByTestId("user-facts")).toContainText("Member (free access)");

  // The user sees the title in place of the level's.
  await them.reload();
  await expect(them.getByTestId("level-title")).toHaveText("Market Wizard");

  // Signed out everywhere: the old session counts as signed out; a new sign-in works.
  await page.getByTestId("signout-form").getByRole("button").click();
  await expect(page.getByTestId("signout-form").getByRole("status")).toHaveText("Signed out everywhere.");
  await them.goto("/leaderboard");
  await expect(them.getByTestId("blocked-notice")).toContainText("signed out on every device");
  await expect(them.getByTestId("auth-links")).toBeVisible();
  await signInAs(them, email);
  await them.goto("/account");
  await expect(them.getByTestId("level-title")).toHaveText("Market Wizard");

  // Suspended: treated as a visitor, told why, and hidden from the boards.
  await page.getByTestId("suspend-form").getByRole("textbox").fill("spam");
  await page.getByTestId("suspend-form").getByRole("button").click();
  await expect(page.getByTestId("suspended-badge")).toBeVisible();
  await them.goto("/leaderboard");
  await expect(them.getByTestId("blocked-notice")).toContainText("Your account is suspended: spam");
  await expect(them.getByTestId("auth-links")).toBeVisible();

  // A level, through an XP adjustment (the user already has 25 XP: Named, an achievement).
  await page.getByTestId("level-form").getByRole("combobox").selectOption("3");
  await page.getByTestId("level-form").getByRole("button").click();
  await expect(page.getByTestId("level-form").getByRole("status")).toHaveText("Set to level 3.");
  await expect(page.getByTestId("user-facts")).toContainText("3 · Market Wizard");
  await expect(page.getByTestId("user-facts")).toContainText("100 XP (adjusted +75)");
  await expect(page.getByTestId("level-form").getByRole("combobox")).toHaveValue("3");
  await page.screenshot({ path: `e2e/screenshots/admin-user-${info.project.name}.png`, fullPage: true });
  const userPage = page.url();
  await page.goto("/leaderboard?h=xp&s=all");
  await expect(page.getByTestId("board-xp")).not.toContainText(nick);
  await page.goto(userPage);

  // Deleting needs the email typed, then takes everything with it.
  const del = page.getByTestId("delete-form");
  await del.getByRole("textbox").fill("wrong@example.com");
  await del.getByRole("button").click();
  await expect(del.getByRole("alert")).toHaveText("Type the account's email to confirm.");
  await del.getByRole("textbox").fill(email);
  await del.getByRole("button").click();
  await page.waitForURL(/\/admin\?deleted=1$/); // no email in the address
  await expect(page.getByRole("status").filter({ hasText: "The account is deleted." })).toBeVisible();
  const left = await withDb((db) => db`
    SELECT (SELECT count(*) FROM app_users WHERE user_id = ${`fake:${email}`})::int
         + (SELECT count(*) FROM xp_adjustments WHERE user_id = ${`fake:${email}`})::int AS n`);
  expect(left[0].n).toBe(0);
  await ctx.close();
});

test("the admin's own page has no suspend or delete", async ({ page }) => {
  await login(page, "/admin", { as: ADMIN_EMAIL });
  await page.goto(`/admin/users/${encodeURIComponent(`fake:${ADMIN_EMAIL}`)}`);
  await expect(page.getByTestId("user-facts")).toContainText("Admin");
  await expect(page.getByTestId("delete-form")).toHaveCount(0);
  await expect(page.getByTestId("suspend-form")).toHaveCount(0);
  await expect(page.getByTestId("signout-form")).toHaveCount(0);
});

test("the user pages are not found for anyone but the admin", async ({ page }) => {
  await login(page, `/admin/users/${encodeURIComponent("fake:member@example.com")}`, { as: "member@example.com" });
  await expect(page.getByTestId("user-facts")).toHaveCount(0);
  await expect(page.getByText(/not found/i).first()).toBeVisible();
});
