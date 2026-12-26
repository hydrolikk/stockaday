import "server-only";
import type { Account } from "./access";
import { accountsSql } from "./accountsDb";
import { blockedBy } from "./blocks";
import { sql } from "./db";
import { displayName } from "./nickname";
import {
  BIG_MOVE, DAYS_KEPT, type InsiderNight, KINDS, type Kind, type Notice, type ScoredCall, achievementNotice,
  articleNotice, callNotice, earningsNotice, insiderNotice, inviteNotice, isNew, levelNotices, moveNotices,
  newestFirst, switches,
} from "./notificationRules";
import { playerXp } from "./votes";

// A player's notifications (SPEC §5.11), worked out on each read from the scores, XP, awards,
// invitations, market data and articles already stored: nothing is written when they happen. Each
// has the time it reached the site, in milliseconds rounded up, so that what was listed counts as
// seen. The account data comes through web_app, the market data and the articles through web_ro.

/** The last DAYS_KEPT days, newest first; with `onlyNew`, what the player has yet to see. */
export async function notices(a: Account, premium: boolean, onlyNew = false): Promise<Notice[]> {
  const inbox = a.notifications;
  if (!inbox) return [];
  const on = switches(inbox.changed, premium);
  const oldest = Date.now() - DAYS_KEPT * 86_400_000;
  const since = onlyNew ? Math.max(oldest, inbox.seenAt) : oldest;
  const from = new Date(since);
  const lists = await Promise.all([
    on.calls ? calls(a.userId, from) : [],
    on.progress ? levels(a.userId, from) : [],
    on.progress ? achievements(a.userId, from) : [],
    on.invites ? invites(a.userId, from) : [],
    on.watchlist ? watched(a.userId, since) : [],
    on.blog ? articles(from) : [],
  ]);
  const list = newestFirst(lists.flat());
  return onlyNew ? list.filter((n) => isNew(n, inbox)) : list;
}

async function calls(userId: string, from: Date): Promise<Notice[]> {
  const rows = await accountsSql()<(Omit<ScoredCall, "ticker"> & { securityId: number })[]>`
    SELECT v.pick_date::text AS "pickDate", v.horizon_days AS horizon, v.direction, r.outcome,
           r.security_id AS "securityId", r.start_close AS "startClose", r.end_close AS "endClose",
           (SELECT coalesce(sum(x.xp), 0)::int FROM xp_events x
            WHERE x.user_id = v.user_id AND x.pick_date = v.pick_date AND x.horizon_days = v.horizon_days) AS xp,
           ceil(extract(epoch FROM r.resolved_at) * 1000)::float8 AS at
    FROM pick_votes v JOIN pick_results r USING (pick_date, horizon_days)
    WHERE v.user_id = ${userId} AND r.resolved_at > ${from}
    ORDER BY r.resolved_at DESC, v.pick_date DESC, v.horizon_days`;
  if (!rows.length) return [];
  const names = await sql<{ security_id: number; ticker: string }[]>`
    SELECT security_id, ticker FROM securities WHERE security_id = ANY(${rows.map((r) => r.securityId)}::int[])`;
  const tickerOf = new Map(names.map((n) => [n.security_id, n.ticker]));
  return rows.map((r) => callNotice({ ...r, ticker: tickerOf.get(r.securityId) ?? null }));
}

async function levels(userId: string, from: Date): Promise<Notice[]> {
  // Backfilled awards (no day) and an admin's adjustments are in the total, but no moment earned them.
  const earned = await accountsSql()<{ at: number; xp: number }[]>`
    SELECT ceil(extract(epoch FROM t) * 1000)::float8 AS at, sum(xp)::int AS xp
    FROM (
      SELECT created_at AS t, 10 AS xp FROM pick_votes WHERE user_id = ${userId}
      UNION ALL SELECT created_at, xp FROM xp_events WHERE user_id = ${userId}
      UNION ALL SELECT awarded_at, xp FROM achievement_awards WHERE user_id = ${userId} AND earned_on IS NOT NULL
    ) e WHERE t > ${from} GROUP BY 1`;
  return earned.length ? levelNotices(await playerXp(userId), earned) : [];
}

async function achievements(userId: string, from: Date): Promise<Notice[]> {
  const rows = await accountsSql()<{ code: string; at: number }[]>`
    SELECT code, ceil(extract(epoch FROM awarded_at) * 1000)::float8 AS at FROM achievement_awards
    WHERE user_id = ${userId} AND earned_on IS NOT NULL AND awarded_at > ${from} ORDER BY code`;
  return rows.flatMap((r) => achievementNotice(r.code, r.at) ?? []);
}

/** Invitations waiting for an answer (an answered one is gone), but not from a blocked player. */
async function invites(userId: string, from: Date): Promise<Notice[]> {
  const rows = await accountsSql()<{ board: string; name: string; owner_id: string; nickname: string | null; player_no: string; at: number }[]>`
    SELECT i.board_id::text AS board, b.name, b.owner_id, u.nickname, u.player_no::text,
           ceil(extract(epoch FROM i.invited_at) * 1000)::float8 AS at
    FROM private_board_invites i JOIN private_boards b USING (board_id) JOIN app_users u ON u.user_id = b.owner_id
    WHERE i.user_id = ${userId} AND i.invited_at > ${from}`;
  const blocked = rows.length ? await blockedBy(userId) : null;
  return rows.filter((r) => !blocked?.has(r.owner_id))
    .map((r) => inviteNotice({ board: r.board, name: r.name, owner: displayName(r.nickname, r.player_no), at: r.at }));
}

/** What happened to a member's stocks since they were added to the watchlist. */
async function watched(userId: string, since: number): Promise<Notice[]> {
  const mine = await accountsSql()<{ security_id: number; added_at: Date }[]>`
    SELECT security_id, added_at FROM watchlist WHERE user_id = ${userId}`;
  if (!mine.length) return [];
  const ids = mine.map((m) => m.security_id);
  const from = mine.map((m) => Math.max(since, m.added_at.getTime()));
  // A new listing arrives with a year of filings: only those less than a week old are news.
  const [earnings, insiders, moves] = await Promise.all([
    sql<{ id: string; ticker: string; form: string; day: string; at: number }[]>`
      SELECT f.accession_no AS id, s.ticker, f.form_type AS form,
             (f.accepted_at AT TIME ZONE 'America/New_York')::date::text AS day,
             ceil(extract(epoch FROM f.added_at) * 1000)::float8 AS at
      FROM unnest(${ids}::int[], ${from}::float8[]) w (security_id, since)
      JOIN securities s USING (security_id) JOIN filings f ON f.cik = s.cik
      WHERE f.is_earnings AND NOT f.is_amendment AND f.added_at > to_timestamp(w.since / 1000)
        AND f.accepted_at > f.added_at - interval '7 days'
      ORDER BY s.ticker`,
    sql<InsiderNight[]>`
      SELECT s.ticker, ceil(extract(epoch FROM f.fetched_at) * 1000)::float8 AS at,
             count(DISTINCT t.owner_name) FILTER (WHERE t.code = 'P')::int AS buyers,
             count(DISTINCT t.owner_name) FILTER (WHERE t.code = 'S')::int AS sellers,
             coalesce(sum(t.shares * t.price) FILTER (WHERE t.code = 'P'), 0)::float8 AS bought,
             coalesce(sum(t.shares * t.price) FILTER (WHERE t.code = 'S'), 0)::float8 AS sold
      FROM unnest(${ids}::int[], ${from}::float8[]) w (security_id, since)
      JOIN securities s USING (security_id) JOIN insider_filings f ON f.cik = s.cik
      JOIN insider_trades t USING (accession_no)
      WHERE f.fetched_at > to_timestamp(w.since / 1000) AND f.accepted_at > f.fetched_at - interval '7 days'
      GROUP BY s.ticker, f.fetched_at ORDER BY s.ticker`,
    // A close has no time of its own: it is on the site once the first price update after it is done.
    sql<{ ticker: string; day: string; change: number; at: number }[]>`
      SELECT s.ticker, p.session_date::text AS day, (p.close / p.before - 1)::float8 AS change,
             ceil(extract(epoch FROM r.done) * 1000)::float8 AS at
      FROM unnest(${ids}::int[], ${from}::float8[]) w (security_id, since)
      JOIN securities s USING (security_id)
      CROSS JOIN LATERAL (
        SELECT session_date, close, lag(close) OVER (ORDER BY session_date) AS before FROM daily_prices
        WHERE security_id = w.security_id AND session_date > (to_timestamp(w.since / 1000) - interval '14 days')::date
      ) p
      CROSS JOIN LATERAL (
        SELECT min(finished_at) AS done FROM job_runs
        WHERE job = 'prices_nightly' AND status IN ('success', 'partial')
          AND started_at > (p.session_date + time '16:00') AT TIME ZONE 'America/New_York'
      ) r
      WHERE p.before > 0 AND abs(p.close / p.before - 1) >= ${BIG_MOVE} AND r.done > to_timestamp(w.since / 1000)`,
  ]);
  return [...earnings.map(earningsNotice), ...insiders.map(insiderNotice), ...moveNotices(moves)];
}

async function articles(from: Date): Promise<Notice[]> {
  const rows = await sql<{ slug: string; title: string; at: number }[]>`
    SELECT slug, title, ceil(extract(epoch FROM published_at) * 1000)::float8 AS at FROM blog_posts
    WHERE status = 'published' AND published_at > ${from}`;
  return rows.map(articleNotice);
}

/** The player has seen the list up to `through`; it never moves back or past now. */
export async function noticesSeen(userId: string, through: number): Promise<void> {
  await accountsSql()`
    UPDATE app_users
    SET notifications_seen_at = greatest(notifications_seen_at, least(to_timestamp(${through}::float8 / 1000), now()))
    WHERE user_id = ${userId}`;
}

/** Turns a kind on or off. A switch back at its default is forgotten, so a later default applies. */
export async function setSwitch(userId: string, kind: Kind, on: boolean): Promise<void> {
  const usual = KINDS.find((k) => k.kind === kind)!.on;
  await accountsSql()`
    UPDATE app_users SET notify = CASE WHEN ${on === usual} THEN notify - ${kind}::text
      ELSE notify || jsonb_build_object(${kind}::text, ${on}::boolean) END
    WHERE user_id = ${userId}`;
}
