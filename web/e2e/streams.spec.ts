import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs, withDb } from "./helpers";

// Streaming channels (SPEC §5.11). With AUTH_FAKE=1 the platform's sign-in is skipped and a
// made-up channel comes back, so nothing leaves the machine.

test.describe("streaming channels", () => {
  test("a player links and unlinks a Twitch channel, and earns Streamer", async ({ page }, info) => {
    const email = `streamer-${info.project.name}@example.com`;
    await withDb((db) => db`DELETE FROM stream_links WHERE user_id = ${`fake:${email}`}`);
    await login(page, "/account", { as: email });
    const section = page.locator("#streaming");
    await expect(section.getByTestId("stream-row-twitch")).toContainText("Not linked");
    await expect(section.getByTestId("stream-row-kick")).toContainText("Not linked");
    await expect(page.locator('#achievements [data-code="streamer"]')).not.toHaveAttribute("data-earned", "true");

    await section.getByTestId("connect-twitch").click();
    await expect(page).toHaveURL(/\/account\?stream=linked-twitch#streaming$/);
    await expect(section.getByTestId("stream-flash")).toHaveText("Your Twitch channel is linked.");
    const channel = `fake_streamer-${info.project.name}_example_com`;
    const row = section.getByTestId("stream-row-twitch");
    await expect(row.getByRole("link", { name: channel })).toHaveAttribute("href", `https://www.twitch.tv/${channel}`);
    await expect(section.getByTestId("stream-twitch")).toHaveAttribute("target", "_blank");
    await expect(page.locator('#achievements [data-code="streamer"]')).toHaveAttribute("data-earned", "true");
    await section.screenshot({ path: `e2e/screenshots/streaming-account-${info.project.name}.png` });

    await row.getByRole("button", { name: "Unlink" }).click();
    await expect(section.getByTestId("stream-flash")).toHaveText("The channel is unlinked.");
    await expect(row).toContainText("Not linked");
    expect(await withDb(async (db) => (await db`SELECT 1 FROM stream_links WHERE user_id = ${`fake:${email}`}`).length)).toBe(0);
  });

  test("a channel linked to another account is refused", async ({ page }, info) => {
    await login(page, "/account", { as: `taker-${info.project.name}@example.com` });
    await page.goto("/api/stream/twitch/connect?channel=bullrun_live"); // Bull Run's, in seed.sql
    await expect(page.locator("#streaming").getByTestId("stream-flash"))
      .toHaveText("That channel is already linked to another account.");
    await expect(page.getByTestId("stream-row-twitch")).toContainText("Not linked");
  });

  test("an answer without the matching cookie links nothing", async ({ page }, info) => {
    await login(page, "/account", { as: `forger-${info.project.name}@example.com` });
    await page.goto("/api/stream/kick/callback?code=fake&state=made-up");
    await expect(page.locator("#streaming").getByTestId("stream-flash")).toContainText("took too long");
    await expect(page.getByTestId("stream-row-kick")).toContainText("Not linked");
  });

  test("the leaderboard and profiles show the channel icons", async ({ page }, info) => {
    await login(page, "/leaderboard", { as: null });
    const board = page.getByTestId("board-right");
    const bull = board.getByRole("row").filter({ hasText: "Bull Run" });
    await expect(bull.getByTestId("stream-twitch")).toHaveAttribute("href", "https://www.twitch.tv/bullrun_live");
    await expect(bull.getByTestId("stream-twitch")).toHaveAttribute("rel", "nofollow noopener noreferrer");
    const bear = board.getByRole("row").filter({ hasText: "BearHug" });
    await expect(bear.getByTestId("stream-kick")).toHaveAttribute("href", "https://kick.com/bearhug");
    await expect(board.getByRole("row").filter({ hasText: "Lucky_7" }).locator(".stream-icon")).toHaveCount(0);
    await board.screenshot({ path: `e2e/screenshots/streaming-leaderboard-${info.project.name}.png` });

    await bull.getByTestId("player-name").click();
    await expect(page.getByTestId("profile-name")).toHaveText("Bull Run");
    await expect(page.getByTestId("profile-head").getByTestId("stream-twitch")).toBeVisible();
  });
});

// The Streamer plan (SPEC §5.6): what members have, given by an admin to a free account with a
// linked channel, until the channel is unlinked.
test.describe("streamer plan", () => {
  const reset = (email: string) => withDb(async (db) => {
    await db`DELETE FROM stream_links WHERE user_id = ${`fake:${email}`}`;
    await db`UPDATE app_users SET streamer = false WHERE user_id = ${`fake:${email}`}`;
  });
  const userPage = (email: string) => `/admin/users/${encodeURIComponent(`fake:${email}`)}`;

  test("an admin switches a player with a linked channel; unlinking ends it", async ({ page, browser }, info) => {
    const email = `plan-${info.project.name}@example.com`;
    await reset(email);
    const ctx = await browser.newContext();
    const them = await ctx.newPage();
    await login(them, "/account", { as: email });
    await expect(them.getByTestId("plan")).toHaveText("Free");
    await them.goto("/stock/BRK.B");
    await expect(them.getByTestId("paywall")).toBeVisible();

    // No channel yet: nothing to switch.
    await login(page, userPage(email), { as: ADMIN_EMAIL });
    const tool = page.getByTestId("streamer-tool");
    await expect(tool).toContainText("no linked channel yet");
    await expect(tool.getByRole("button")).toHaveCount(0);

    await them.goto("/api/stream/twitch/connect");
    await expect(them.getByTestId("stream-flash")).toHaveText("Your Twitch channel is linked.");
    await expect(them.getByTestId("plan")).toHaveText("Free"); // linking alone gives nothing
    await expect(them.getByTestId("streamer-plan")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("user-facts")).toContainText("Twitch: fake_plan-");
    await tool.getByRole("button", { name: "Switch to Streamer" }).click();
    await expect(tool.getByRole("status")).toHaveText("Switched to Streamer.");
    await expect(page.getByTestId("user-facts").locator("div").filter({ hasText: "Type" })).toContainText("Streamer");
    await tool.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/streamer-admin-user-${info.project.name}.png` });

    // They now have what members have, and nothing to pay.
    await them.goto("/stock/BRK.B");
    await expect(them.getByTestId("last-close")).toBeVisible();
    await expect(them.getByTestId("paywall")).toHaveCount(0);
    await them.goto("/pricing");
    await expect(them.getByTestId("already-member")).toContainText("free with the Streamer plan");
    await them.goto("/account");
    await expect(them.getByTestId("plan")).toHaveText("Streamer");
    await expect(them.getByTestId("streamer-plan")).toContainText("It ends if you unlink your channel, and your stream pictures are deleted.");
    await them.screenshot({ path: `e2e/screenshots/streamer-account-${info.project.name}.png`, fullPage: true });

    // With two channels, the plan lasts until the last one goes.
    await them.goto("/api/stream/kick/connect");
    await expect(them.getByTestId("streamer-plan")).toContainText("both channels");
    await them.getByTestId("stream-row-twitch").getByRole("button", { name: "Unlink" }).click();
    await expect(them.getByTestId("stream-flash")).toHaveText("The channel is unlinked.");
    await expect(them.getByTestId("plan")).toHaveText("Streamer");
    await them.getByTestId("stream-row-kick").getByRole("button", { name: "Unlink" }).click();
    await expect(them.getByTestId("plan")).toHaveText("Free");
    await them.goto("/stock/BRK.B");
    await expect(them.getByTestId("paywall")).toBeVisible();

    // Linking again does not bring it back: the admin decides.
    await them.goto("/api/stream/kick/connect");
    await expect(them.getByTestId("plan")).toHaveText("Free");
    await reset(email);
    await ctx.close();
  });

  test("the admin's list switches too, and the server checks the channel again", async ({ page }, info) => {
    const email = `listed-${info.project.name}@example.com`;
    await reset(email);
    await login(page, "/account", { as: email });
    await page.goto("/api/stream/twitch/connect");
    await expect(page.getByTestId("stream-flash")).toHaveText("Your Twitch channel is linked.");

    await signInAs(page, ADMIN_EMAIL);
    await page.goto(`/admin?q=${encodeURIComponent(email)}`);
    const row = page.getByTestId("users").getByRole("row").filter({ hasText: email });
    await expect(row.getByTestId("stream-twitch")).toBeVisible();
    await row.getByRole("button", { name: `Switch to Streamer: ${email}` }).click();
    await expect(row).toContainText("On · remove");
    await expect(row.getByRole("cell").nth(1)).toHaveText("Streamer");
    await page.getByTestId("users").locator("..").screenshot({ path: `e2e/screenshots/streamer-admin-list-${info.project.name}.png` });
    await row.getByRole("button", { name: `End the Streamer plan of ${email}` }).click();
    await expect(row.getByRole("cell").nth(1)).toHaveText("Free");

    // The channel goes while the admin has the page open: the switch is refused.
    await page.goto(userPage(email));
    await withDb((db) => db`DELETE FROM stream_links WHERE user_id = ${`fake:${email}`}`);
    await page.getByTestId("streamer-form").getByRole("button", { name: "Switch to Streamer" }).click();
    await expect(page.getByTestId("streamer-form").getByRole("alert")).toContainText("linked Twitch or Kick channel");
    await page.reload();
    await expect(page.getByTestId("user-facts").locator("div").filter({ hasText: "Type" })).toContainText("Free");
  });

  test("a paying member is not offered the plan", async ({ page }) => {
    await login(page, userPage("payer@example.com"), { as: ADMIN_EMAIL });
    await expect(page.getByTestId("streamer-tool")).toContainText("They pay for a membership");
    await expect(page.getByTestId("streamer-tool").getByRole("button")).toHaveCount(0);
  });
});
