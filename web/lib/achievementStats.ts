import "server-only";
import { accountsSql } from "./accountsDb";
import { type AchievementState, type AchievementStats, evaluate } from "./achievements";
import { sql } from "./db";
import { FIRST_SEASON, type Season, parseSeason, seasonOf, seasonsUpTo } from "./seasons";
import { HORIZONS } from "./voteDates";
import { leaderboard, playerStreaks, playerXp, xpBoard } from "./votes";

// The totals the achievements read (SPEC §5.11), for one player, from what is stored: votes and
// their scores, streaks, XP, finished seasons, the leaderboard name and private leaderboards.

type Scored = { pick_date: string; horizon_days: number; direction: "up" | "down"; outcome: "up" | "down"; contrarian: boolean };

export async function achievementStats(userId: string, today: string): Promise<AchievementStats> {
  const db = accountsSql();
  const [[base], scored, streaks, xp, bestFinish] = await Promise.all([
    db<{ votes: number; both: boolean; named: boolean; hosts: boolean; members: number }[]>`
      SELECT (SELECT count(*)::int FROM pick_votes WHERE user_id = ${userId}) AS votes,
             EXISTS (SELECT 1 FROM pick_votes WHERE user_id = ${userId}
                     GROUP BY pick_date HAVING count(*) > 1) AS both,
             (SELECT nickname IS NOT NULL FROM app_users WHERE user_id = ${userId}) IS TRUE AS named,
             EXISTS (SELECT 1 FROM private_boards WHERE owner_id = ${userId}) AS hosts,
             (SELECT count(*)::int FROM private_board_members m JOIN private_boards b USING (board_id)
              WHERE b.owner_id = ${userId}) AS members`,
    db<Scored[]>`
      SELECT v.pick_date::text, v.horizon_days, v.direction, r.outcome,
             (r.outcome = v.direction AND (
                SELECT count(*) FILTER (WHERE o.direction <> v.direction) > count(*) FILTER (WHERE o.direction = v.direction)
                FROM pick_votes o WHERE o.pick_date = v.pick_date AND o.horizon_days = v.horizon_days)) AS contrarian
      FROM pick_votes v JOIN pick_results r USING (pick_date, horizon_days)
      WHERE v.user_id = ${userId} AND r.outcome IN ('up', 'down')`,
    playerStreaks(userId, today),
    playerXp(userId),
    bestSeasonFinish(userId, today),
  ]);

  // Sectors come from the market data (read-only role), by pick day.
  const sectorOf = new Map<string, string>();
  if (scored.length) {
    const rows = await sql<{ pick_date: string; sector: string | null }[]>`
      SELECT p.pick_date::text, s.sector FROM stock_of_the_day p JOIN securities s USING (security_id)
      WHERE p.pick_date = ANY(${[...new Set(scored.map((v) => v.pick_date))]}::date[])`;
    for (const r of rows) if (r.sector) sectorOf.set(r.pick_date, r.sector);
  }
  const sectors = new Map<string, { right: number; scored: number }>();
  let right = 0, right90 = 0, upRight = 0, downRight = 0, contrarian = 0;
  for (const v of scored) {
    const ok = v.outcome === v.direction;
    const sector = sectorOf.get(v.pick_date);
    if (sector) {
      const t = sectors.get(sector) ?? { right: 0, scored: 0 };
      t.scored++;
      if (ok) t.right++;
      sectors.set(sector, t);
    }
    if (!ok) continue;
    right++;
    if (v.horizon_days === 90) right90++;
    if (v.direction === "up") upRight++; else downRight++;
    if (v.contrarian) contrarian++;
  }
  const inSectors = [...sectors.values()];
  return {
    votes: base.votes, bothWays: base.both,
    bestDaily: streaks.bestDaily, bestRight: streaks.bestRight,
    right, right90, contrarian, upRight, downRight,
    sectorsRight: inSectors.filter((t) => t.right > 0).length,
    bestSector: Math.max(0, ...inSectors.filter((t) => t.right / t.scored >= 0.7).map((t) => t.right)),
    scored: scored.length, accuracy: scored.length ? right / scored.length : 0,
    bestFinish, xp, named: base.named, hosts: base.hosts, boardMembers: base.members,
  };
}

/** The player's best final rank on any public board of a finished season, or null. */
async function bestSeasonFinish(userId: string, today: string): Promise<number | null> {
  const current = seasonOf(today).key;
  const finished: Season[] = seasonsUpTo(today).filter((s) => s.key !== current && s.key >= FIRST_SEASON);
  let best: number | null = null;
  for (const s of finished) {
    const season = parseSeason(s.key, today)!;
    const [xp, ...boards] = await Promise.all([xpBoard(userId, season), ...HORIZONS.map((h) => leaderboard(userId, h, season))]);
    const ranks = [xp.me?.rank, ...boards.flatMap((b) => [b.me?.rightRank, b.me?.accuracyRank ?? undefined])]
      .filter((r): r is number => typeof r === "number");
    for (const r of ranks) best = best === null ? r : Math.min(best, r);
  }
  return best;
}

export async function achievementsFor(userId: string, today: string): Promise<AchievementState[]> {
  return evaluate(await achievementStats(userId, today));
}
