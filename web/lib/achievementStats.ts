import "server-only";
import { accountsSql } from "./accountsDb";
import { type AchievementState, type AchievementStats, FORTUNE_REVENUE, evaluate } from "./achievements";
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
    db<{ votes: number; both: boolean; named: boolean; hosts: boolean; members: number; streams: number }[]>`
      SELECT (SELECT count(*)::int FROM pick_votes WHERE user_id = ${userId}) AS votes,
             EXISTS (SELECT 1 FROM pick_votes WHERE user_id = ${userId}
                     GROUP BY pick_date HAVING count(*) > 1) AS both,
             (SELECT nickname IS NOT NULL FROM app_users WHERE user_id = ${userId}) IS TRUE AS named,
             EXISTS (SELECT 1 FROM private_boards WHERE owner_id = ${userId}) AS hosts,
             (SELECT count(*)::int FROM private_board_members m JOIN private_boards b USING (board_id)
              WHERE b.owner_id = ${userId}) AS members,
             (SELECT count(*)::int FROM stream_links WHERE user_id = ${userId}) AS streams`,
    db<Scored[]>`
      SELECT v.pick_date::text, v.horizon_days, v.direction, r.outcome,
             (r.outcome = v.direction AND (
                SELECT count(*) FILTER (WHERE o.direction <> v.direction) > count(*) FILTER (WHERE o.direction = v.direction)
                FROM pick_votes o WHERE o.pick_date = v.pick_date AND o.horizon_days = v.horizon_days)) AS contrarian
      FROM pick_votes v JOIN pick_results r USING (pick_date, horizon_days)
      WHERE v.user_id = ${userId} AND r.outcome IN ('up', 'down')
      ORDER BY v.pick_date, v.horizon_days`,
    playerStreaks(userId, today),
    playerXp(userId),
    bestSeasonFinish(userId, today),
  ]);

  // Sectors and company size come from the market data (read-only role), by pick day. A
  // Fortune 500-sized company is a US filer whose latest fiscal year's revenue is at least
  // FORTUNE_REVENUE.
  const sectorOf = new Map<string, string>();
  const fortune = new Set<string>();
  if (scored.length) {
    const rows = await sql<{ pick_date: string; sector: string | null; big: boolean }[]>`
      SELECT p.pick_date::text, s.sector,
             (NOT s.is_foreign_filer AND coalesce((
                SELECT (f.items->>'revenue')::float8 FROM financial_statements f
                WHERE f.cik = s.cik AND f.period_kind = 'FY'
                ORDER BY f.period_end DESC LIMIT 1), 0) >= ${FORTUNE_REVENUE}) AS big
      FROM stock_of_the_day p JOIN securities s USING (security_id)
      WHERE p.pick_date = ANY(${[...new Set(scored.map((v) => v.pick_date))]}::date[])`;
    for (const r of rows) {
      if (r.sector) sectorOf.set(r.pick_date, r.sector);
      if (r.big) fortune.add(r.pick_date);
    }
  }
  const sectors = new Map<string, { right: number; scored: number }>();
  let right = 0, right90 = 0, upRight = 0, downRight = 0, contrarian = 0, fortuneRight = 0;
  let wrongRun = 0, bestWrong = 0;
  for (const v of scored) {
    const ok = v.outcome === v.direction;
    if (v.horizon_days === 7) { // scored in pick order; flat and void calls are not in the list
      wrongRun = ok ? 0 : wrongRun + 1;
      bestWrong = Math.max(bestWrong, wrongRun);
    }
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
    if (fortune.has(v.pick_date)) fortuneRight++;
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
    wrong: scored.length - right, bestWrong, fortuneRight, streams: base.streams,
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
