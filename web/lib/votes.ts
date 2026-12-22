import "server-only";
import { accountsSql } from "./accountsDb";
import { sql } from "./db";
import { displayName } from "./nickname";
import type { Season } from "./seasons";
import { streamsOf } from "./streams";
import type { StreamLink } from "./streamRules";
import { HORIZONS, type Horizon, voteWindow } from "./voteDates";

export type { Horizon } from "./voteDates";

// Up-or-down votes and the leaderboard (SPEC §5.11). Votes and names are account data (web_app);
// the scores come from pick_results, which the nightly `jobs.votes` writes.

export type Direction = "up" | "down";
export type Outcome = "up" | "down" | "flat" | "void";

/** Scored votes a player needs before they appear in the accuracy ranking (LEADERBOARD_MIN_VOTES). */
export function minAccuracyVotes(): number {
  const n = Number(process.env.LEADERBOARD_MIN_VOTES);
  return Number.isInteger(n) && n > 0 ? n : 10;
}
/** Rows shown in each ranking. */
export const BOARD_SIZE = 50;

/** One of the pick's two votes, as one viewer sees it. */
export interface HorizonVote {
  horizon: Horizon;
  myVote: Direction | null;
  up: number;
  down: number;
  startsFrom: string;         // the session whose close it is compared with
  scoredAfter: string;        // the session whose close decides it
}

export interface VoteState {
  pickDate: string;
  open: boolean;              // today's pick is stored, so votes can be taken
  asOf: number;               // the server's clock when read (ms), where the box's countdown starts
  votes: HorizonVote[];       // in HORIZONS order
  xp: number | null;          // the viewer's total XP (null for visitors)
  streak: number | null;      // days in a row with a vote, today's included (null for visitors)
}

export async function voteState(userId: string | null, pickDate: string): Promise<VoteState> {
  const db = accountsSql();
  const [pick] = await db<{ open: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM stock_of_the_day WHERE pick_date = ${pickDate}) AS open`;
  const counts = await db<{ horizon_days: Horizon; direction: Direction; n: number }[]>`
    SELECT horizon_days, direction, count(*)::int AS n FROM pick_votes
    WHERE pick_date = ${pickDate} GROUP BY horizon_days, direction`;
  const mine = userId
    ? await db<{ horizon_days: Horizon; direction: Direction }[]>`
        SELECT horizon_days, direction FROM pick_votes
        WHERE user_id = ${userId} AND pick_date = ${pickDate}`
    : [];
  const [xp, streaks] = userId
    ? await Promise.all([playerXp(userId), playerStreaks(userId, pickDate)]) : [null, null];
  const count = (h: Horizon, d: Direction) =>
    counts.find((c) => c.horizon_days === h && c.direction === d)?.n ?? 0;
  return {
    pickDate, open: pick.open, asOf: Date.now(),
    votes: HORIZONS.map((h) => {
      const { start, end } = voteWindow(pickDate, null, h);
      return {
        horizon: h, myVote: mine.find((m) => m.horizon_days === h)?.direction ?? null,
        up: count(h, "up"), down: count(h, "down"), startsFrom: start, scoredAfter: end,
      };
    }),
    xp, streak: streaks?.daily ?? null,
  };
}

/** Records the vote if the user has none for that pick and horizon yet; a vote is never changed. */
export async function castVote(userId: string, pickDate: string, horizon: Horizon, direction: Direction): Promise<void> {
  await accountsSql()`
    INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)
    SELECT ${userId}, ${pickDate}, ${horizon}, ${direction}
    WHERE EXISTS (SELECT 1 FROM stock_of_the_day WHERE pick_date = ${pickDate})
    ON CONFLICT (user_id, pick_date, horizon_days) DO NOTHING`;
}

export interface Player {
  userId: string;
  playerNo: number;
  name: string;
  nickname: string | null;
  title: string | null;      // a custom title an admin gave, shown in place of the level's
  right: number;
  wrong: number;
  accuracy: number;          // right / (right + wrong), 0..1
  rightRank: number;
  accuracyRank: number | null; // null below minAccuracyVotes()
  xp: number;
  streams: StreamLink[];       // linked Twitch or Kick channels
  bot: boolean;                // a robot player (SPEC §5.11)
}

export interface Leaderboard {
  byRight: Player[];
  byAccuracy: Player[];
  me: Player | null;
  players: number;           // everyone with at least one scored vote
}

type BoardRow = {
  user_id: string; nickname: string | null; player_no: string; custom_title: string | null; is_bot: boolean; right_n: number; wrong_n: number;
  right_rank: number; acc_rank: number | null; players: number; xp: number;
};

/**
 * The boards for one horizon: lifetime, or the votes whose deciding close falls in a season;
 * everyone, or only the members of a private leaderboard (boardId).
 */
export async function leaderboard(
  userId: string | null, horizon: Horizon, season: Season | null = null, boardId: number | null = null,
): Promise<Leaderboard> {
  const min = minAccuracyVotes();
  const from = season?.start ?? null;
  const to = season?.end ?? null;
  const rows = await accountsSql()<BoardRow[]>`
    WITH scored AS (
      SELECT v.user_id,
             count(*) FILTER (WHERE v.direction = r.outcome)::int AS right_n,
             count(*) FILTER (WHERE v.direction <> r.outcome)::int AS wrong_n
      FROM pick_votes v JOIN pick_results r USING (pick_date, horizon_days)
      WHERE r.outcome IN ('up', 'down') AND v.horizon_days = ${horizon}
        AND (${from}::date IS NULL OR r.end_session BETWEEN ${from}::date AND ${to}::date)
        AND (${boardId}::bigint IS NULL OR v.user_id IN
             (SELECT user_id FROM private_board_members WHERE board_id = ${boardId}::bigint))
      GROUP BY v.user_id
    ), ranked AS (
      SELECT s.*, u.nickname, u.player_no, u.custom_title, u.is_bot,
             s.right_n::float8 / (s.right_n + s.wrong_n) AS acc,
             rank() OVER (ORDER BY s.right_n DESC,
                          s.right_n::float8 / (s.right_n + s.wrong_n) DESC)::int AS right_rank,
             CASE WHEN s.right_n + s.wrong_n >= ${min} THEN
               rank() OVER (PARTITION BY s.right_n + s.wrong_n >= ${min}
                            ORDER BY s.right_n::float8 / (s.right_n + s.wrong_n) DESC,
                                     s.right_n DESC)::int END AS acc_rank,
             count(*) OVER ()::int AS players
      FROM scored s JOIN app_users u USING (user_id)
      WHERE u.suspended_at IS NULL
    )
    SELECT r.user_id, nickname, player_no::text, custom_title, is_bot, right_n, wrong_n, right_rank, acc_rank, players,
           coalesce(x.xp, 0) AS xp
    FROM ranked r LEFT JOIN player_xp x USING (user_id)
    WHERE right_rank <= ${BOARD_SIZE} OR acc_rank <= ${BOARD_SIZE} OR r.user_id = ${userId ?? ""}
    ORDER BY player_no`;
  const streams = await streamsOf(rows.map((r) => r.user_id));
  const players = rows.map((r): Player => ({
    userId: r.user_id, playerNo: Number(r.player_no), name: displayName(r.nickname, r.player_no), nickname: r.nickname,
    title: r.custom_title,
    right: r.right_n, wrong: r.wrong_n, accuracy: r.right_n / (r.right_n + r.wrong_n),
    rightRank: r.right_rank, accuracyRank: r.acc_rank, xp: r.xp, streams: streams.get(r.user_id) ?? [], bot: r.is_bot,
  }));
  return {
    byRight: players.filter((p) => p.rightRank <= BOARD_SIZE).sort((a, b) => a.rightRank - b.rightRank),
    byAccuracy: players.filter((p) => p.accuracyRank !== null && p.accuracyRank <= BOARD_SIZE)
      .sort((a, b) => a.accuracyRank! - b.accuracyRank!),
    me: players.find((p) => p.userId === userId) ?? null,
    players: rows[0]?.players ?? 0,
  };
}

export interface MyVote {
  pickDate: string;
  horizon: Horizon;
  ticker: string | null;
  direction: Direction;
  outcome: Outcome | null;   // null: not scored yet
  startClose: number | null;
  endClose: number | null;
  scoredAfter: string;
}

/** The user's latest votes (both horizons), newest first, with their scores. */
export async function myVotes(userId: string, limit = 40): Promise<MyVote[]> {
  return voteRows(userId, limit, null);
}

/** A player's latest votes, newest first; with `before`, only those on earlier pick days. */
export async function voteRows(userId: string, limit: number, before: string | null): Promise<MyVote[]> {
  const rows = await accountsSql()<{
    pick_date: string; horizon_days: Horizon; direction: Direction; outcome: Outcome | null; start_session: string | null;
    start_close: number | null; end_close: number | null; end_session: string | null;
  }[]>`
    SELECT v.pick_date::text, v.horizon_days, v.direction, r.outcome, r.start_session::text,
           r.start_close, r.end_close, r.end_session::text
    FROM pick_votes v LEFT JOIN pick_results r USING (pick_date, horizon_days)
    WHERE v.user_id = ${userId} AND (${before}::date IS NULL OR v.pick_date < ${before}::date)
    ORDER BY v.pick_date DESC, v.horizon_days LIMIT ${limit}`;
  if (!rows.length) return [];
  const tickers = await sql<{ pick_date: string; ticker: string }[]>`
    SELECT p.pick_date::text, s.ticker FROM stock_of_the_day p JOIN securities s USING (security_id)
    WHERE p.pick_date = ANY(${rows.map((r) => r.pick_date)}::date[])`;
  const tickerOf = new Map(tickers.map((t) => [t.pick_date, t.ticker]));
  return rows.map((r) => ({
    pickDate: r.pick_date, horizon: r.horizon_days, ticker: tickerOf.get(r.pick_date) ?? null,
    direction: r.direction, outcome: r.outcome, startClose: r.start_close, endClose: r.end_close,
    scoredAfter: r.end_session ?? voteWindow(r.pick_date, r.start_session, r.horizon_days).end,
  }));
}

/** The user's leaderboard name, the nickname they chose (if any) and their default name. */
export async function playerName(userId: string): Promise<{ name: string; nickname: string | null; fallback: string; title: string | null }> {
  const [r] = await accountsSql()<{ nickname: string | null; player_no: string; custom_title: string | null }[]>`
    SELECT nickname, player_no::text, custom_title FROM app_users WHERE user_id = ${userId}`;
  if (!r) return { name: "", nickname: null, fallback: "", title: null };
  return {
    name: displayName(r.nickname, r.player_no), nickname: r.nickname, fallback: displayName(null, r.player_no),
    title: r.custom_title,
  };
}

/** Sets the user's nickname; false if another player has it (in any case). */
export async function setNickname(userId: string, nickname: string | null): Promise<boolean> {
  try {
    await accountsSql()`
      UPDATE app_users SET nickname = ${nickname}, updated_at = now() WHERE user_id = ${userId}`;
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return false; // unique_violation
    throw err;
  }
}

/** The user's total XP: a vote's worth at once, the rest as the nightly job awards it. */
export async function playerXp(userId: string): Promise<number> {
  const [r] = await accountsSql()<{ xp: number }[]>`SELECT xp FROM player_xp WHERE user_id = ${userId}`;
  return r?.xp ?? 0;
}

export interface XpBoard {
  rows: XpPlayer[];
  me: XpPlayer | null;
  players: number;          // everyone with any XP
}

export interface XpPlayer {
  userId: string;
  playerNo: number;
  name: string;
  title: string | null;
  xp: number;             // in the season (or lifetime)
  totalXp: number;        // lifetime, for the level
  rank: number;
  streams: StreamLink[];
  bot: boolean;
}

/**
 * Players ranked by XP: lifetime, or earned in a season (xp_ledger). Ties share a rank and list
 * the earlier player first.
 */
export async function xpBoard(userId: string | null, season: Season | null = null, boardId: number | null = null): Promise<XpBoard> {
  const from = season?.start ?? null;
  const to = season?.end ?? null;
  const rows = await accountsSql()<{ user_id: string; nickname: string | null; player_no: string; custom_title: string | null; is_bot: boolean; xp: number; total: number; rank: number; players: number }[]>`
    WITH earned AS (
      SELECT user_id, sum(xp)::int AS xp FROM xp_ledger
      WHERE (${from}::date IS NULL OR earned_on BETWEEN ${from}::date AND ${to}::date)
        AND (${boardId}::bigint IS NULL OR user_id IN
             (SELECT user_id FROM private_board_members WHERE board_id = ${boardId}::bigint))
      GROUP BY user_id
    ), ranked AS (
      SELECT e.user_id, e.xp, t.xp AS total, u.nickname, u.player_no, u.custom_title, u.is_bot,
             rank() OVER (ORDER BY e.xp DESC)::int AS rank, count(*) OVER ()::int AS players
      FROM earned e JOIN player_xp t USING (user_id) JOIN app_users u USING (user_id)
      WHERE e.xp > 0 AND u.suspended_at IS NULL
    )
    SELECT user_id, nickname, player_no::text, custom_title, is_bot, xp, total, rank, players FROM ranked
    WHERE rank <= ${BOARD_SIZE} OR user_id = ${userId ?? ""}
    ORDER BY rank, player_no`;
  const streams = await streamsOf(rows.map((r) => r.user_id));
  const all = rows.map((r): XpPlayer => ({
    userId: r.user_id, playerNo: Number(r.player_no), name: displayName(r.nickname, r.player_no), title: r.custom_title,
    xp: r.xp, totalXp: r.total, rank: r.rank, streams: streams.get(r.user_id) ?? [], bot: r.is_bot,
  }));
  return {
    rows: all.filter((p) => p.rank <= BOARD_SIZE), me: all.find((p) => p.userId === userId) ?? null,
    players: rows[0]?.players ?? 0,
  };
}

export interface Streaks {
  daily: number;            // days in a row with a vote, today's included
  bestDaily: number;
  right: number;            // 1-week calls right in a row
  bestRight: number;
}

/**
 * The user's streaks. The nightly job counts days through the day before its run (as_of); days
 * since then that have a vote are added here, up to the first day without one.
 */
export async function playerStreaks(userId: string, today: string): Promise<Streaks> {
  const db = accountsSql();
  const [s] = await db<{ daily_streak: number; best_daily_streak: number; right_streak: number; best_right_streak: number; as_of: string }[]>`
    SELECT daily_streak, best_daily_streak, right_streak, best_right_streak, as_of::text
    FROM player_stats WHERE user_id = ${userId}`;
  const from = s?.as_of ?? null;
  const recent = await db<{ d: string }[]>`
    SELECT DISTINCT pick_date::text AS d FROM pick_votes
    WHERE user_id = ${userId} AND pick_date <= ${today}
      AND (${from}::date IS NULL OR pick_date >= ${from}::date)
    ORDER BY 1`;
  const voted = new Set(recent.map((r) => r.d));
  let daily = s?.daily_streak ?? 0;
  if (from === null) {
    // Not counted yet: the run of days ending today (or yesterday).
    daily = 0;
    for (let d = voted.has(today) ? today : shiftDay(today, -1); voted.has(d); d = shiftDay(d, -1)) daily++;
  } else {
    for (let d = from; d <= today; d = shiftDay(d, 1)) {
      if (voted.has(d)) daily++;
      else if (d < today) break;
    }
  }
  return {
    daily, bestDaily: Math.max(daily, s?.best_daily_streak ?? 0),
    right: s?.right_streak ?? 0, bestRight: s?.best_right_streak ?? 0,
  };
}

function shiftDay(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
