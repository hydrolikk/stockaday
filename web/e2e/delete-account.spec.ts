import { expect, test } from "@playwright/test";
import { signValue } from "../lib/auth";
import { fakeCookieValue } from "../lib/fakeUser";
import { ADMIN_EMAIL, MEMBER_EMAIL, PORT, SESSION_SECRET } from "./env";
import { login, withDb } from "./helpers";

// Deleting one's own account (SPEC §5.6), on a throwaway account per project.

test("a player deletes their own account, and everything with it", async ({ page }, info) => {
  const email = `leaving-${info.project.name}@example.com`;
  const id = `fake:${email}`;
  await withDb((db) => db`DELETE FROM app_users WHERE user_id = ${id}`);
  await login(page, "/account", { as: email });
  // A subscription, a watched stock and an invitation to go with it.
  await withDb(async (db) => {
    await db`UPDATE app_users SET subscription_id = 'sub_leaving', subscription_status = 'active',
      current_period_end = now() + interval '20 days' WHERE user_id = ${id}`;
    await db`INSERT INTO watchlist (user_id, security_id) SELECT ${id}, security_id FROM securities ORDER BY security_id LIMIT 1`;
    await db`INSERT INTO invites (email) VALUES (${email}) ON CONFLICT DO NOTHING`;
  });
  await page.reload();

  const box = page.getByTestId("delete-account");
  await expect(box).toContainText("Your membership ends at once too");
  await box.getByRole("button", { name: "Delete my account" }).click();
  const typed = box.getByLabel(`Type your email address, ${email}, to confirm`);
  await expect(typed).toBeFocused();
  await box.screenshot({ path: `e2e/screenshots/delete-account-${info.project.name}.png` });

  // Backing out, or another address, deletes nothing.
  await box.getByRole("button", { name: "Keep my account" }).click();
  await expect(typed).toHaveCount(0);
  await box.getByRole("button", { name: "Delete my account" }).click();
  await typed.fill("someone@example.com");
  await box.getByRole("button", { name: "Delete for good" }).click();
  await expect(box.getByRole("alert")).toHaveText("Type your account's email address to confirm.");
  await expect(page).toHaveURL(/\/account$/);

  await typed.fill(` ${email.toUpperCase()}`);
  await box.getByRole("button", { name: "Delete for good" }).click();
  await page.waitForURL("**/delete-account?done=1");
  await expect(page.getByRole("heading", { level: 1, name: "Your account is deleted" })).toBeVisible();
  await expect(page.getByTestId("auth-links")).toBeVisible(); // signed out
  await expect(page.getByTestId("delete-link")).toHaveCount(0);
  await page.screenshot({ path: `e2e/screenshots/delete-account-done-${info.project.name}.png`, fullPage: true });

  const [left] = await withDb((db) => db<{ n: number }[]>`
    SELECT ((SELECT count(*) FROM app_users WHERE user_id = ${id})
          + (SELECT count(*) FROM watchlist WHERE user_id = ${id})
          + (SELECT count(*) FROM invites WHERE email = ${email}))::int AS n`);
  expect(left.n).toBe(0);
});

test("someone who signed in days ago signs in again first", async ({ page, context }, info) => {
  const email = `long-ago-${info.project.name}@example.com`;
  await login(page, "/account", { as: email });
  const value = fakeCookieValue(email, false, Date.now() - 3 * 86_400_000);
  await context.addCookies([{ name: "sad_fake_user", value: await signValue(SESSION_SECRET, value), url: `http://localhost:${PORT}` }]);
  await page.reload();

  const box = page.getByTestId("delete-account");
  await box.getByRole("button", { name: "Delete my account" }).click();
  await expect(box).toContainText("log in again first");
  await expect(box.getByRole("button", { name: "Delete for good" })).toHaveCount(0);
  await box.getByRole("button", { name: "Log in again" }).click();
  await page.waitForURL(/\/auth\/sign-in\?next=%2Faccount%23delete$/);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL("**/account#delete");
  await expect(box).toBeInViewport();
  await box.getByRole("button", { name: "Delete my account" }).click();
  await expect(box.getByRole("button", { name: "Delete for good" })).toBeVisible();
});

test("anyone can read how, without the site password", async ({ page }, info) => {
  await page.goto("/delete-account");
  await expect(page).toHaveURL(/\/delete-account$/);
  await expect(page.getByRole("heading", { level: 1, name: "Delete your account" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What is kept" })).toBeVisible();
  await expect(page.getByTestId("delete-link")).toHaveText("Log in to delete your account");
  await expect(page.getByTestId("delete-link")).toHaveAttribute("href", "/auth/sign-in?next=%2Faccount%23delete");
  await page.screenshot({ path: `e2e/screenshots/delete-account-page-${info.project.name}.png`, fullPage: true });
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?next=/); // the rest stays closed
});

test("the legal pages open without the site password too", async ({ page }) => {
  for (const [path, title] of [["/privacy", "Privacy policy"], ["/terms", "Terms of use"], ["/disclaimer", "Not investment advice"]]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }
  for (const path of ["/privacy/x", "/about", "/leaderboard"]) { // the rest stays closed
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/login\?next=/);
  }
});

test("the page leads a signed-in player to the button, and the policy leads to the page", async ({ page }) => {
  await login(page, "/account", { as: MEMBER_EMAIL });
  await page.goto("/privacy");
  await page.getByRole("link", { name: "How to delete your account" }).click();
  await page.getByTestId("delete-link").click();
  await page.waitForURL("**/account#delete");
  await expect(page.getByTestId("delete-account")).toBeInViewport();
  // An address someone else made up does not say that this account is gone.
  await page.goto("/delete-account?done=1");
  await expect(page.getByRole("heading", { level: 1, name: "Delete your account" })).toBeVisible();
});

test("an admin has no such button, and a preview deletes nothing", async ({ page, context }) => {
  await login(page, "/account", { as: ADMIN_EMAIL });
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByTestId("delete-account")).toHaveCount(0);
  await context.addCookies([{ name: "sad_view_as", value: "free", url: `http://localhost:${PORT}` }]);
  await page.reload();
  const box = page.getByTestId("delete-account");
  await box.getByRole("button", { name: "Delete my account" }).click();
  await box.getByLabel(/to confirm/).fill(ADMIN_EMAIL);
  await box.getByRole("button", { name: "Delete for good" }).click();
  await expect(box.getByRole("alert")).toContainText("Nothing was deleted");
  const [row] = await withDb((db) => db<{ n: number }[]>`SELECT count(*)::int AS n FROM app_users WHERE email = ${ADMIN_EMAIL}`);
  expect(row.n).toBe(1);
});
