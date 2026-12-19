import "server-only";
import { accountsSql } from "./accountsDb";
import { sql } from "./db";
import { displayName } from "./nickname";
import { voteWindow } from "./voteDates";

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

export interface VoteState {
  pickDate: string;
  open: boolean;              // today's pick is stored, so votes can be taken
  myVote: Direction | null;
  up: number;
  down: number;
  scoredAfter: string;        // the session whose close decides it
}

export async function voteState(userId: string | null, pickDate: string): Promise<VoteState> {
  const db = accountsSql();
  const [pick] = await db<{ open: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM stock_of_the_day WHERE pick_date = ${pickDate}) AS open`;
  const counts = await db<{ direction: Direction; n: number }[]>`
    SELECT direction, count(*)::int AS n FROM pick_votes WHERE pick_date = ${pickDate}
    GROUP BY direction`;
  const mine = userId
    ? await db<{ direction: Direction }[]>`
        SELECT direction FROM pick_votes WHERE user_id = ${userId} AND pick_date = ${pickDate}`
    : [];
  const by = Object.fromEntries(counts.map((c) => [c.direction, c.n]));
  return {
    pickDate, open: pick.open, myVote: mine[0]?.direction ?? null,
    up: by.up ?? 0, down: by.down ?? 0, scoredAfter: voteWindow(pickDate).end,
  };
}

/** Records the vote if the user has none for that pick yet; a vote is never changed. */
export async function castVote(userId: string, pickDate: string, direction: Direction): Promise<void> {
  await accountsSql()`
    INSERT INTO pick_votes (user_id, pick_date, direction)
    SELECT ${userId}, ${pickDate}, ${direction}
    WHERE EXISTS (SELECT 1 FROM stock_of_the_day WHERE pick_date = ${pickDate})
    ON CONFLICT (user_id, pick_date) DO NOTHING`;
}

export interface Player {
  userId: string;
  name: string;
  nickname: string | null;
  right: number;
  wrong: number;
  accuracy: number;          // right / (right + wrong), 0..1
  rightRank: number;
  accuracyRank: number | null; // null below minAccuracyVotes()
}

export interface Leaderboard {
  byRight: Player[];
  byAccuracy: Player[];
  me: Player | null;
  players: number;           // everyone with at least one scored vote
}

type BoardRow = {
  user_id: string; nickname: string | null; player_no: string; right_n: number; wrong_n: number;
  right_rank: number; acc_rank: number | null; players: number;
};

export async function leaderboard(userId: string | null): Promise<Leaderboard> {
  const min = minAccuracyVotes();
  const rows = await accountsSql()<BoardRow[]>`
    WITH scored AS (
      SELECT v.user_id,
             count(*) FILTER (WHERE v.direction = r.outcome)::int AS right_n,
             count(*) FILTER (WHERE v.direction <> r.outcome)::int AS wrong_n
      FROM pick_votes v JOIN pick_results r USING (pick_date)
      WHERE r.outcome IN ('up', 'down')
      GROUP BY v.user_id
    ), ranked AS (
      SELECT s.*, u.nickname, u.player_no,
             s.right_n::float8 / (s.right_n + s.wrong_n) AS acc,
             rank() OVER (ORDER BY s.right_n DESC,
                          s.right_n::float8 / (s.right_n + s.wrong_n) DESC)::int AS right_rank,
             CASE WHEN s.right_n + s.wrong_n >= ${min} THEN
               rank() OVER (PARTITION BY s.right_n + s.wrong_n >= ${min}
                            ORDER BY s.right_n::float8 / (s.right_n + s.wrong_n) DESC,
                                     s.right_n DESC)::int END AS acc_rank,
             count(*) OVER ()::int AS players
      FROM scored s JOIN app_users u USING (user_id)
    )
    SELECT user_id, nickname, player_no::text, right_n, wrong_n, right_rank, acc_rank, players
    FROM ranked
    WHERE right_rank <= ${BOARD_SIZE} OR acc_rank <= ${BOARD_SIZE} OR user_id = ${userId ?? ""}
    ORDER BY player_no`;
  const players = rows.map((r): Player => ({
    userId: r.user_id, name: displayName(r.nickname, r.player_no), nickname: r.nickname,
    right: r.right_n, wrong: r.wrong_n, accuracy: r.right_n / (r.right_n + r.wrong_n),
    rightRank: r.right_rank, accuracyRank: r.acc_rank,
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
  ticker: string | null;
  direction: Direction;
  outcome: Outcome | null;   // null: not scored yet
  startClose: number | null;
  endClose: number | null;
  scoredAfter: string;
}

/** The user's latest votes, newest first, with their scores. */
export async function myVotes(userId: string, limit = 30): Promise<MyVote[]> {
  const rows = await accountsSql()<{
    pick_date: string; direction: Direction; outcome: Outcome | null; start_session: string | null;
    start_close: number | null; end_close: number | null; end_session: string | null;
  }[]>`
    SELECT v.pick_date::text, v.direction, r.outcome, r.start_session::text, r.start_close,
           r.end_close, r.end_session::text
    FROM pick_votes v LEFT JOIN pick_results r USING (pick_date)
    WHERE v.user_id = ${userId} ORDER BY v.pick_date DESC LIMIT ${limit}`;
  if (!rows.length) return [];
  const tickers = await sql<{ pick_date: string; ticker: string }[]>`
    SELECT p.pick_date::text, s.ticker FROM stock_of_the_day p JOIN securities s USING (security_id)
    WHERE p.pick_date = ANY(${rows.map((r) => r.pick_date)}::date[])`;
  const tickerOf = new Map(tickers.map((t) => [t.pick_date, t.ticker]));
  return rows.map((r) => ({
    pickDate: r.pick_date, ticker: tickerOf.get(r.pick_date) ?? null, direction: r.direction,
    outcome: r.outcome, startClose: r.start_close, endClose: r.end_close,
    scoredAfter: r.end_session ?? voteWindow(r.pick_date, r.start_session).end,
  }));
}

/** The user's leaderboard name, the nickname they chose (if any) and their default name. */
export async function playerName(userId: string): Promise<{ name: string; nickname: string | null; fallback: string }> {
  const [r] = await accountsSql()<{ nickname: string | null; player_no: string }[]>`
    SELECT nickname, player_no::text FROM app_users WHERE user_id = ${userId}`;
  if (!r) return { name: "", nickname: null, fallback: "" };
  return { name: displayName(r.nickname, r.player_no), nickname: r.nickname, fallback: displayName(null, r.player_no) };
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
