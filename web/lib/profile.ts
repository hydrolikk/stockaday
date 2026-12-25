import "server-only";
import { accountsSql } from "./accountsDb";
import { sql } from "./db";
import { displayName } from "./nickname";
import { seasonOf } from "./seasons";
import { HORIZONS, type Horizon } from "./voteDates";
import type { Direction, MyVote, Outcome } from "./votes";
import { voteRows } from "./votes";

// A player's public profile (/player/<player_no>, SPEC §5.11): what the leaderboard already
// shows about them, in more detail. Never an email or account name, never their private
// leaderboards, and never a vote on a pick whose day is not over (so nobody copies a call).

/** Scored calls a sector needs before its accuracy shows (PROFILE_SECTOR_MIN, default 5). */
export function sectorMin(): number {
  const n = Number(process.env.PROFILE_SECTOR_MIN);
  return Number.isInteger(n) && n > 0 ? n : 5;
}
/** Recent calls listed. */
export const RECENT_CALLS = 20;

export interface Tally { right: number; wrong: number }

export interface Profile {
  userId: string;
  playerNo: number;
  name: string;
  nickname: string | null;        // the name they chose; null while they show as "Player <n>"
  title: string | null;           // a custom title an admin gave
  bot: boolean;                   // a robot player (SPEC §5.11)
  memberSince: string;            // ISO date of the account's creation
  byHorizon: Record<Horizon, Tally & { waiting: number; uncounted: number }>;
  seasons: { key: string; label: string; byHorizon: Record<Horizon, Tally> }[]; // newest first
  sectors: { sector: string; right: number; scored: number }[];                 // at least sectorMin() scored
  calls: { up: number; down: number; upTally: Tally; downTally: Tally };
  contrarian: number;              // right calls against most of the crowd
  recent: MyVote[];
}

type VoteRow = {
  pick_date: string; horizon_days: Horizon; direction: Direction; outcome: Outcome | null;
  end_session: string | null; contrarian: boolean;
};

/** The player with that number, if they have cast at least one vote on a finished pick day. */
export async function profileByNumber(playerNo: number, today: string): Promise<Profile | null> {
  const db = accountsSql();
  const [u] = await db<{ user_id: string; nickname: string | null; player_no: string; created_at: string; custom_title: string | null; is_bot: boolean }[]>`
    SELECT user_id, nickname, player_no::text, created_at::date::text AS created_at, custom_title, is_bot
    FROM app_users WHERE player_no = ${playerNo} AND suspended_at IS NULL`;
  if (!u) return null;
  // Votes on finished pick days, each with its score and whether, when right, it beat the crowd.
  const votes = await db<VoteRow[]>`
    SELECT v.pick_date::text, v.horizon_days, v.direction, r.outcome, r.end_session::text,
           (r.outcome = v.direction AND (
              SELECT count(*) FILTER (WHERE o.direction <> v.direction) > count(*) FILTER (WHERE o.direction = v.direction)
              FROM pick_votes o WHERE o.pick_date = v.pick_date AND o.horizon_days = v.horizon_days)) IS TRUE AS contrarian
    FROM pick_votes v LEFT JOIN pick_results r USING (pick_date, horizon_days)
    WHERE v.user_id = ${u.user_id} AND v.pick_date < ${today}`;
  if (!votes.length) return null;

  const empty = () => ({ right: 0, wrong: 0, waiting: 0, uncounted: 0 });
  const byHorizon = Object.fromEntries(HORIZONS.map((h) => [h, empty()])) as Profile["byHorizon"];
  const seasons = new Map<string, Profile["seasons"][number]>();
  const calls = { up: 0, down: 0, upTally: { right: 0, wrong: 0 }, downTally: { right: 0, wrong: 0 } };
  let contrarian = 0;
  for (const v of votes) {
    const h = byHorizon[v.horizon_days];
    calls[v.direction]++;
    if (v.outcome === null) { h.waiting++; continue; }
    if (v.outcome === "flat" || v.outcome === "void") { h.uncounted++; continue; }
    const right = v.outcome === v.direction;
    if (right) h.right++; else h.wrong++;
    const t = v.direction === "up" ? calls.upTally : calls.downTally;
    if (right) t.right++; else t.wrong++;
    if (v.contrarian) contrarian++;
    const s = seasonOf(v.end_session!);
    if (!seasons.has(s.key)) {
      seasons.set(s.key, {
        key: s.key, label: s.label,
        byHorizon: Object.fromEntries(HORIZONS.map((x) => [x, { right: 0, wrong: 0 }])) as Record<Horizon, Tally>,
      });
    }
    const st = seasons.get(s.key)!.byHorizon[v.horizon_days];
    if (right) st.right++; else st.wrong++;
  }

  // Sectors come from the market data (read-only role), by pick day.
  const scored = votes.filter((v) => v.outcome === "up" || v.outcome === "down");
  const sectorOf = new Map<string, string>();
  if (scored.length) {
    const rows = await sql<{ pick_date: string; sector: string | null }[]>`
      SELECT p.pick_date::text, s.sector FROM stock_of_the_day p JOIN securities s USING (security_id)
      WHERE p.pick_date = ANY(${[...new Set(scored.map((v) => v.pick_date))]}::date[])`;
    for (const r of rows) if (r.sector) sectorOf.set(r.pick_date, r.sector);
  }
  const bySector = new Map<string, { right: number; scored: number }>();
  for (const v of scored) {
    const sector = sectorOf.get(v.pick_date);
    if (!sector) continue;
    const t = bySector.get(sector) ?? { right: 0, scored: 0 };
    t.scored++;
    if (v.outcome === v.direction) t.right++;
    bySector.set(sector, t);
  }

  return {
    userId: u.user_id,
    playerNo: Number(u.player_no),
    name: displayName(u.nickname, u.player_no),
    nickname: u.nickname,
    title: u.custom_title,
    bot: u.is_bot,
    memberSince: u.created_at,
    byHorizon,
    seasons: [...seasons.values()].sort((a, b) => b.key.localeCompare(a.key)),
    sectors: [...bySector.entries()].filter(([, t]) => t.scored >= sectorMin())
      .map(([sector, t]) => ({ sector, ...t }))
      .sort((a, b) => b.right / b.scored - a.right / a.scored || b.scored - a.scored),
    calls,
    contrarian,
    recent: await voteRows(u.user_id, RECENT_CALLS, today),
  };
}

export interface HeadToHead {
  together: number;     // picks and horizons both voted on, on finished pick days
  agreed: number;
  scored: number;       // of those, scored up or down
  youRight: number;
  themRight: number;
}

/** The viewer against the player, on the calls they both made (finished pick days only). */
export async function headToHead(viewerId: string, playerId: string, today: string): Promise<HeadToHead> {
  const [r] = await accountsSql()<HeadToHead[]>`
    SELECT count(*)::int AS together,
           count(*) FILTER (WHERE a.direction = b.direction)::int AS agreed,
           count(r.outcome) FILTER (WHERE r.outcome IN ('up', 'down'))::int AS scored,
           count(*) FILTER (WHERE r.outcome = a.direction)::int AS "youRight",
           count(*) FILTER (WHERE r.outcome = b.direction)::int AS "themRight"
    FROM pick_votes a
    JOIN pick_votes b ON b.pick_date = a.pick_date AND b.horizon_days = a.horizon_days AND b.user_id = ${playerId}
    LEFT JOIN pick_results r ON r.pick_date = a.pick_date AND r.horizon_days = a.horizon_days
    WHERE a.user_id = ${viewerId} AND a.pick_date < ${today}`;
  return r;
}
