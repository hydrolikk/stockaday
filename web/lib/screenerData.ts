import "server-only";
import type postgres from "postgres";
import { sql } from "./db";
import {
  MIN_DOLLARS, MIN_PRICE, PAGE_SIZE, PRESETS, type Column, type Rule, type Screen, type ScreenRow, type SortKey,
  pageCount, rulesOf,
} from "./screener";

// The screener's queries (SPEC §5.15), on the market data (web_ro). The rules are in screener.ts.

type Fragment = postgres.PendingQuery<postgres.Row[]>;

/** Before migration 0041 has run (at the next nightly run), the score columns don't exist yet. */
const NOT_READY = "42703"; // undefined_column

async function whenReady<T>(query: Promise<T>): Promise<T | null> {
  try {
    return await query;
  } catch (e) {
    if ((e as { code?: string }).code === NOT_READY) return null;
    throw e;
  }
}

/** The stocks to screen, `x`: listed, priced within a week of the latest session, and (unless
 * `thin`) above the stock of the day's floor. */
function stocks(thin: boolean): Fragment {
  return sql`
    latest AS (SELECT max(as_of_session) AS day FROM key_stats),
    buys AS (
      SELECT t.cik, count(DISTINCT t.owner_name)::int AS buyers, sum(t.shares * t.price)::float8 AS bought
      FROM insider_trades t, latest
      WHERE t.code = 'P' AND t.trade_date > latest.day - 90
      GROUP BY t.cik
    ),
    x AS (
      SELECT s.security_id, s.ticker, s.name, s.sector, k.last_close AS close, k.change_1d,
             k.market_cap AS cap, k.pe_ttm AS pe, c.pe_percentile, c.swings, c.momentum,
             c.strength, c.strength_score, c.bankruptcy_zone,
             coalesce(b.buyers, 0) AS buyers, coalesce(b.bought, 0) AS bought
      FROM securities s
      CROSS JOIN latest
      JOIN key_stats k USING (security_id)
      LEFT JOIN stock_scores c USING (security_id)
      LEFT JOIN buys b ON b.cik = s.cik
      WHERE s.is_active AND k.as_of_session >= latest.day - 7
        ${thin ? sql`` : sql`AND k.last_close >= ${MIN_PRICE}::float8
          AND k.last_close::float8 * k.avg_volume_3m >= ${MIN_DOLLARS}::float8`}
    )`;
}

function condition({ column, rule }: { column: Column; rule: Rule }): Fragment {
  const c = sql(column);
  if ("is" in rule) return sql`${c} = ${rule.is}`;
  const from = rule.from === undefined ? sql`true` : sql`${c} >= ${rule.from}::float8`;
  const below = rule.below === undefined ? sql`true` : sql`${c} < ${rule.below}::float8`;
  const upTo = rule.upTo === undefined ? sql`true` : sql`${c} <= ${rule.upTo}::float8`;
  return sql`(${from} AND ${below} AND ${upTo})`;
}

const all = (rules: { column: Column; rule: Rule }[]): Fragment =>
  rules.reduce((sum, r) => sql`${sum} AND ${condition(r)}`, sql`true`);

const ORDER: Record<SortKey, () => Fragment> = {
  size: () => sql`cap DESC NULLS LAST`,
  pe: () => sql`(pe > 0) DESC NULLS LAST, pe NULLS LAST`,
  past: () => sql`pe_percentile NULLS LAST`,
  swings: () => sql`swings NULLS LAST`,
  trend: () => sql`momentum DESC NULLS LAST`,
  strength: () => sql`strength_score DESC NULLS LAST`,
  insiders: () => sql`buyers DESC, bought DESC`,
  name: () => sql`ticker`,
};

export async function screenSectors(): Promise<string[]> {
  const rows = await sql<{ sector: string }[]>`
    SELECT DISTINCT sector FROM securities
    WHERE is_active AND sector IS NOT NULL AND sector <> 'Unclassified' ORDER BY sector`;
  return rows.map((r) => r.sector);
}

export interface ScreenResult {
  /** The session of the latest prices; null when there are none. */
  day: string | null;
  total: number;
  /** The page shown: the last one when the address asks for one past the end. */
  page: number;
  rows: ScreenRow[];
}

/** One page of the stocks that pass every filter; null when the scores' columns aren't there yet. */
export async function runScreen(s: Screen): Promise<ScreenResult | null> {
  const where = () => all(rulesOf(s));
  const counted = await whenReady(sql<{ total: number; day: string | null }[]>`
    WITH ${stocks(s.thin)}
    SELECT (SELECT count(*)::int FROM x WHERE ${where()}) AS total, day::text FROM latest`);
  if (!counted) return null;
  const { total, day } = counted[0];
  const page = Math.min(s.page, pageCount(total));
  const rows = total === 0 ? [] : await sql<{
    security_id: number; ticker: string; name: string; sector: string | null; close: number | null;
    change_1d: number | null; cap: number | null; pe: number | null; pe_percentile: number | null;
    swings: number | null; momentum: number | null; strength: ScreenRow["strength"];
    strength_score: number | null; bankruptcy_zone: ScreenRow["zone"]; buyers: number; bought: number;
  }[]>`
    WITH ${stocks(s.thin)}
    SELECT * FROM x WHERE ${where()}
    ORDER BY ${ORDER[s.sort]()}, cap DESC NULLS LAST, ticker
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
  return {
    day, total, page,
    rows: rows.map((r) => ({
      id: r.security_id, ticker: r.ticker, name: r.name, sector: r.sector, close: r.close,
      change1d: r.change_1d, cap: r.cap, pe: r.pe, pePercentile: r.pe_percentile, swings: r.swings,
      momentum: r.momentum, strength: r.strength, strengthScore: r.strength_score,
      zone: r.bankruptcy_zone, buyers: r.buyers, bought: r.bought,
    })),
  };
}

/** How many stocks each ready-made screen finds, by its id; null before the columns exist. */
export async function presetCounts(): Promise<Record<string, number> | null> {
  const counts = PRESETS.map((p) => sql`
    count(*) FILTER (WHERE ${all(rulesOf({ sector: null, choices: p.choices }))})::int AS ${sql(p.id)}`);
  const rows = await whenReady(sql<Record<string, number>[]>`
    WITH ${stocks(false)}
    SELECT ${counts.reduce((sum, c) => sql`${sum}, ${c}`)} FROM x`);
  return rows && rows[0];
}
