import { expect, test } from "@playwright/test";
import { login, withDb } from "./helpers";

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
