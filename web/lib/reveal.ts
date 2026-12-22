import "server-only";
import { accountsSql } from "./accountsDb";
import { sql } from "./db";
import { type Reveal, type RevealCall, type RevealRank, SHOWN, movePath, tallyXp } from "./revealRules";
import type { Horizon } from "./voteDates";
import { type Direction, type Outcome, playerXp } from "./votes";

// The player's calls scored since the last ones they were shown (SPEC §5.11), for the homepage's
// results reveal. `jobs.votes` writes a score and its XP in one transaction, so a call found here
// already has its XP. app_users.results_seen_at says how far the player has seen.

type Row = {
  pick_date: string; horizon_days: Horizon; direction: Direction; outcome: Outcome; security_id: number;
  start_session: string | null; start_close: number | null; end_session: string | null; end_close: number | null;
  through: string; xp: number; contrarian: number; streak: number;
};

/** The new results, the latest first; null when there are none. */
export async function newResults(userId: string): Promise<Reveal | null> {
  let rows: Row[];
  try {
    rows = await accountsSql()<Row[]>`
      SELECT v.pick_date::text, v.horizon_days, v.direction, r.outcome, r.security_id,
             r.start_session::text, r.start_close, r.end_session::text, r.end_close,
             (max(r.resolved_at) OVER ())::text AS through,
             coalesce(e.xp, 0)::int AS xp, coalesce(e.contrarian, 0)::int AS contrarian,
             coalesce(e.streak, 0)::int AS streak
      FROM app_users u
      JOIN pick_votes v USING (user_id)
      JOIN pick_results r USING (pick_date, horizon_days)
      LEFT JOIN LATERAL (
        SELECT sum(x.xp) AS xp, sum(x.xp) FILTER (WHERE x.kind = 'contrarian') AS contrarian,
               sum(x.xp) FILTER (WHERE x.kind = 'right_streak') AS streak
        FROM xp_events x
        WHERE x.user_id = v.user_id AND x.pick_date = v.pick_date AND x.horizon_days = v.horizon_days
      ) e ON true
      WHERE u.user_id = ${userId} AND r.resolved_at > u.results_seen_at
      ORDER BY r.end_session DESC NULLS LAST, v.pick_date DESC, v.horizon_days`;
  } catch (e) {
    // The site can be deployed before the migration has run: no reveal until then.
    if ((e as { code?: string }).code === "42703") return null; // undefined_column
    throw e;
  }
  if (!rows.length) return null;

  const gained = tallyXp(rows);
  // The first deciding close among them: the rank is compared with the one before that day.
  const since = rows.flatMap((r) => r.end_session ?? []).sort()[0];
  const [names, paths, xp, rank] = await Promise.all([
    sql<{ security_id: number; ticker: string }[]>`
      SELECT security_id, ticker FROM securities WHERE security_id = ANY(${rows.map((r) => r.security_id)}::int[])`,
    Promise.all(rows.slice(0, SHOWN).map(closesOf)),
    playerXp(userId),
    gained && since ? xpRank(userId, since) : null,
  ]);
  const tickerOf = new Map(names.map((n) => [n.security_id, n.ticker]));
  return {
    calls: rows.map((r, i): RevealCall => ({
      pickDate: r.pick_date, horizon: r.horizon_days, ticker: tickerOf.get(r.security_id) ?? null,
      direction: r.direction, outcome: r.outcome, startClose: r.start_close, endClose: r.end_close,
      endSession: r.end_session, path: paths[i] ?? [], xp: r.xp, contrarian: r.contrarian, streak: r.streak,
    })),
    xp, rank,
    // As Postgres wrote it, to the microsecond: a JS Date would round it down and show the same
    // result again.
    through: rows[0].through,
  };
}

async function closesOf(r: Row): Promise<number[]> {
  if (!r.start_session || !r.end_session) return [];
  const closes = await sql<{ date: string; close: number }[]>`
    SELECT session_date::text AS date, close FROM daily_prices
    WHERE security_id = ${r.security_id} AND session_date BETWEEN ${r.start_session} AND ${r.end_session}
    ORDER BY session_date`;
  return movePath(r.start_close, r.end_close, closes, r.start_session, r.end_session);
}

/** The player's place on the lifetime XP board, now and before `since` (from the dated ledger). */
async function xpRank(userId: string, since: string): Promise<RevealRank | null> {
  const [r] = await accountsSql()<{ rank: number; before: number | null; players: number }[]>`
    WITH p AS (
      SELECT l.user_id, sum(l.xp) AS xp,
             coalesce(sum(l.xp) FILTER (WHERE l.earned_on IS NULL OR l.earned_on < ${since}::date), 0) AS was
      FROM xp_ledger l JOIN app_users u USING (user_id)
      WHERE u.suspended_at IS NULL
      GROUP BY l.user_id
    )
    SELECT (SELECT count(*) + 1 FROM p WHERE p.xp > me.xp)::int AS rank,
           CASE WHEN me.was > 0 THEN (SELECT count(*) + 1 FROM p WHERE p.was > me.was)::int END AS before,
           (SELECT count(*) FROM p WHERE p.xp > 0)::int AS players
    FROM p me WHERE me.user_id = ${userId}`;
  return r ? { ...r, since } : null;
}

/** Marks every result up to `through` as seen by the player; it never moves back or past now. */
export async function resultsSeen(userId: string, through: string): Promise<void> {
  await accountsSql()`
    UPDATE app_users SET results_seen_at = greatest(results_seen_at, least(${through}::timestamptz, now()))
    WHERE user_id = ${userId}`;
}
