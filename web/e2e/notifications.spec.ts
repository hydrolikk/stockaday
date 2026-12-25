import { type Page, expect, test } from "@playwright/test";
import { login, withDb, withSeenLock } from "./helpers";

// The bell and the notifications page (SPEC §5.11). Each project has its own member, whose
// watchlist holds two made-up delisted companies, so no other page changes; the scored calls are
// BearHug's, from the seed.

const id = (email: string) => `fake:${email}`;
const bell = (page: Page) => page.getByRole("banner").getByTestId("bell");
const rows = (page: Page) => page.getByTestId("notice");
const titles = (page: Page) => rows(page).locator("strong").allTextContents();

/** A member who has read their list up to yesterday, and whose world has moved on since. */
async function member(project: string) {
  const [email, host] = [`notices-${project}@example.com`, `notices-host-${project}@example.com`];
  const cik = project === "phone" ? 990101 : 990201;
  await withDb((sql) => sql.begin(async (db) => {
    await db`DELETE FROM app_users WHERE user_id IN (${id(email)}, ${id(host)})`;
    await db`INSERT INTO app_users (user_id, email, nickname, premium_override, notifications_seen_at, results_seen_at) VALUES
      (${id(email)}, ${email}, ${`Notices ${project}`}, true, now() - interval '1 day', now() - interval '1 day'),
      (${id(host)}, ${host}, ${`Host ${project}`}, false, now(), now())`;
    // 85 XP, of which 50 an hour ago: level 2 starts at 50.
    await db`INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction, created_at)
      VALUES (${id(email)}, '2026-12-10', 90, 'up', now() - interval '6 days')`;
    await db`INSERT INTO achievement_awards (user_id, code, xp, earned_on, awarded_at) VALUES
      (${id(email)}, 'named', 25, current_date - 5, now() - interval '5 days'),
      (${id(email)}, 'first-call', 25, current_date, now() - interval '1 hour'),
      (${id(email)}, 'both-ways', 25, current_date, now() - interval '1 hour')`;
    const [b] = await db<{ board_id: string }[]>`
      INSERT INTO private_boards (owner_id, name, join_code)
      VALUES (${id(host)}, 'Friday picks', ${project === "phone" ? "phonephone22" : "desktopdesk2"}) RETURNING board_id`;
    await db`INSERT INTO private_board_invites (board_id, user_id, invited_at)
      VALUES (${b.board_id}, ${id(email)}, now() - interval '10 minutes')`;

    for (const [i, ticker, move] of [[0, "ACME", 0.92], [1, "GLOB", 1.06]] as const) {
      const [s] = await db<{ id: number }[]>`
        INSERT INTO securities (ticker, name, cik, is_active, first_listed_seen, delisted_on)
        VALUES (${ticker}, ${`${ticker} Example Inc.`}, ${cik + i}, false, '2026-01-01', current_date) RETURNING security_id AS id`;
      await db`INSERT INTO watchlist (user_id, security_id, added_at) VALUES (${id(email)}, ${s.id}, now() - interval '10 days')`;
      await db`INSERT INTO daily_prices (security_id, session_date, open, high, low, close, volume) VALUES
        (${s.id}, current_date - 4, 50, 50, 50, 50, 1000), (${s.id}, current_date - 3, 50, 50, 50, 50, 1000),
        (${s.id}, current_date - 2, 50, 50, 50, ${50 * move}, 1000)`;
    }
    await db`INSERT INTO job_runs (job, started_at, finished_at, status)
      VALUES ('prices_nightly', now() - interval '5 hours', now() - interval '4 hours', 'success')`;
    // An earnings release, and one from a year of history that only arrived with it.
    await db`INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at, is_earnings, title, url, session_date, added_at) VALUES
      (${`${cik}-new`}, ${cik}, '8-K', false, now() - interval '9 hours', true, 'x', 'https://www.sec.gov/', current_date, now() - interval '3 hours'),
      (${`${cik}-old`}, ${cik}, '8-K', false, now() - interval '20 days', true, 'x', 'https://www.sec.gov/', current_date - 20, now() - interval '3 hours')`;
    await db`INSERT INTO insider_filings (accession_no, cik, accepted_at, document, fetched_at)
      VALUES (${`${cik}-form4`}, ${cik}, now() - interval '9 hours', 'x.xml', now() - interval '2 hours')`;
    await db`INSERT INTO insider_trades (accession_no, seq, cik, owner_name, owner_role, trade_date, code, shares, price) VALUES
      (${`${cik}-form4`}, 1, ${cik}, 'EXAMPLE JANE', 'Director', current_date, 'P', 1000, 46),
      (${`${cik}-form4`}, 2, ${cik}, 'EXAMPLE JOHN', 'Director', current_date, 'S', 30000, 46)`;
  }));
  return email;
}

const saved = (email: string) => withDb(async (db) => {
  const [u] = await db<{ notify: object; behind: number }[]>`
    SELECT notify, extract(epoch FROM now() - notifications_seen_at)::float8 AS behind FROM app_users WHERE user_id = ${id(email)}`;
  return u;
});

test("a member's bell counts what is new, the page lists it, and each kind has a switch", async ({ page }, info) => {
  const project = info.project.name;
  const email = await member(project);
  await login(page, "/market", { as: email });
  await expect(bell(page).getByTestId("bell-count")).toHaveText("7 new");
  await expect(bell(page)).toHaveAccessibleName("Notifications 7 new");
  await page.getByRole("banner").screenshot({ path: `e2e/screenshots/notifications-bell-${project}.png` });

  await bell(page).click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  const all = [
    `Host ${project} invited you to Friday picks`,
    "You reached level 2", "Achievement unlocked: Both Ways", "Achievement unlocked: First Call",
    "Insider trades at ACME", "ACME reported its earnings", "2 large moves on your watchlist",
  ];
  expect(await titles(page)).toHaveLength(8);
  expect((await titles(page)).slice(0, 7)).toEqual(all.map((t) => `New: ${t}`));
  await expect(rows(page).last()).toContainText("Achievement unlocked");
  await expect(rows(page).last()).not.toHaveAttribute("data-new"); // read before
  await expect(rows(page).filter({ hasText: "Insider trades" })).toContainText("1 insider bought $46,000 of shares · 1 insider sold $1.4M of shares");
  await expect(rows(page).filter({ hasText: "large moves" })).toContainText("ACME −8.0% · GLOB +6.0% on");
  await expect(rows(page).filter({ hasText: "large moves" })).toHaveAttribute("href", "/watchlist");
  await expect(rows(page).filter({ hasText: "earnings" })).toHaveAttribute("href", "/stock/ACME#news");
  await expect(rows(page).first()).toHaveAttribute("href", "/account#private-leaderboards");
  await expect(bell(page).getByTestId("bell-count")).toHaveCount(0);
  await page.screenshot({ path: `e2e/screenshots/notifications-${project}.png`, fullPage: true });

  // Seen: no count on the page before when going back, nor on a new one; the list stays.
  await expect.poll(async () => (await saved(email)).behind).toBeLessThan(11 * 60);
  await page.goBack();
  await expect(page).toHaveURL(/\/market$/);
  await expect(bell(page)).toBeVisible();
  await expect(bell(page).getByTestId("bell-count")).toHaveCount(0);
  await page.goto("/notifications");
  await expect(rows(page)).toHaveCount(8);
  await expect(page.locator("[data-new]")).toHaveCount(0);

  // The switches: only what differs from the defaults is stored.
  const settings = page.getByTestId("notice-settings");
  const kind = (name: string) => settings.getByRole("checkbox", { name });
  await expect(settings.getByRole("checkbox")).toHaveCount(5);
  await expect(kind("Blog")).not.toBeChecked();
  await kind("Levels and achievements").uncheck();
  await expect(rows(page)).toHaveCount(4);
  await kind("Blog").check();
  await expect.poll(async () => (await saved(email)).notify).toEqual({ progress: false, blog: true });
  await page.reload();
  await expect(kind("Levels and achievements")).not.toBeChecked();
  await expect(kind("Blog")).toBeChecked();
  await kind("Levels and achievements").check();
  await expect(rows(page).filter({ hasText: "Achievement" })).toHaveCount(3);
  expect((await saved(email)).notify).toEqual({ blog: true });

  // Without a membership there is no watchlist: neither its lines nor its switch.
  await withDb((db) => db`UPDATE app_users SET premium_override = false, notify = '{}' WHERE user_id = ${id(email)}`);
  await page.reload();
  await expect(settings.getByRole("checkbox")).toHaveCount(4);
  await expect(rows(page)).toHaveCount(5);
});

test("scored calls: right and wrong; those the homepage has shown are not counted again", async ({ page }) => {
  await withSeenLock(async (db) => {
    const bear = "fake:bear@example.com";
    const wind = (list: number, results: number) => db`
      UPDATE app_users SET notifications_seen_at = now() - ${list} * interval '1 day',
        results_seen_at = now() - ${results} * interval '1 day' WHERE user_id = ${bear}`;
    // Read three days ago: two calls since, and the level their XP reached (all the seeded XP is of today).
    await wind(3, 3);
    await login(page, "/market", { as: "bear@example.com" });
    await expect(bell(page).getByTestId("bell-count")).toHaveText("3 new");
    // The homepage has shown them all.
    await wind(3, 0);
    await page.reload();
    await expect(page.getByTestId("market-link")).toBeVisible();
    await expect(bell(page).getByTestId("bell-count")).toHaveCount(0);

    await page.goto("/notifications");
    const right = rows(page).filter({ hasText: "Your 1-week call on BRK.B was right" });
    await expect(right).toContainText("You said Up · +2.36% · +25 XP");
    await expect(right).toHaveAttribute("href", "/leaderboard#your-calls");
    await expect(rows(page).filter({ hasText: "Your 1-week call on META was wrong" })).toContainText("You said Up · −3.12%");
    await db`UPDATE app_users SET notifications_seen_at = now(), results_seen_at = now() WHERE user_id = ${bear}`;
  });
});

test("visitors have no bell, and the page asks them to log in", async ({ page }) => {
  await login(page, "/market", { as: null });
  await expect(page.getByTestId("menu-button")).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
  await page.goto("/notifications");
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=\/notifications$/);
});

test("a new account's list is empty", async ({ page }, info) => {
  await login(page, "/market", { as: `notices-new-${info.project.name}@example.com` });
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await bell(page).click();
  await expect(page.getByTestId("no-notices")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});
