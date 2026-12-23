import "server-only";
import { sql } from "@/lib/db";
import {
  type BreadthRow, type LevelRow, PERIODS, type PeriodKey, type SectorTable, sectorTable, wellCovered,
} from "@/lib/market";

const missingTable = (e: unknown) => (e as { code?: string }).code === "42P01";

/** The last year of market breadth (SPEC §6.9), oldest first; [] before migration 0028. */
export async function getBreadth(): Promise<BreadthRow[]> {
  try {
    const rows = await sql<{
      date: string; stocks: number; n50: number; above50: number; n200: number; above200: number;
      n_hl: number; new_highs: number; new_lows: number; advancers: number; decliners: number;
      unchanged: number;
    }[]>`
      SELECT session_date::text AS date, stocks, n50, above50, n200, above200, n_hl, new_highs,
             new_lows, advancers, decliners, unchanged
      FROM market_breadth ORDER BY session_date DESC LIMIT 260`;
    return wellCovered(rows.reverse().map((r) => ({
      date: r.date, stocks: r.stocks, n50: r.n50, above50: r.above50, n200: r.n200,
      above200: r.above200, nHl: r.n_hl, newHighs: r.new_highs, newLows: r.new_lows,
      advancers: r.advancers, decliners: r.decliners, unchanged: r.unchanged,
    })));
  } catch (e) {
    if (missingTable(e)) return [];
    throw e;
  }
}

/** Each sector index's return over 1, 3, 6 and 12 months and the year to date, against the
 *  S&P 500 over the same sessions. Sessions for which most stocks have no price are skipped, as
 *  in wellCovered. Null before the analytics job has run. */
export async function getSectorTable(): Promise<SectorTable | null> {
  const backs = PERIODS.flatMap((p) => (p.back == null ? [] : [p.back]));
  const rows = await sql<{ sector: string; k: number; date: string; level: number; n: number; ytd: boolean }[]>`
    WITH per_day AS (
      SELECT session_date, sum(n_constituents) AS n FROM sector_index GROUP BY session_date
      ORDER BY session_date DESC LIMIT 260
    ), usual AS (
      SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY n) AS n FROM per_day
    ), cal AS (
      SELECT session_date, (row_number() OVER (ORDER BY session_date DESC) - 1)::int AS k
      FROM per_day WHERE n * 2 >= (SELECT n FROM usual)
    ), y0 AS (
      SELECT max(session_date) AS d FROM cal
      WHERE session_date < date_trunc('year', (SELECT session_date FROM cal WHERE k = 0))
    )
    SELECT s.sector, c.k, s.session_date::text AS date, s.level, s.n_constituents AS n,
           s.session_date = (SELECT d FROM y0) AS ytd
    FROM sector_index s JOIN cal c USING (session_date)
    WHERE c.k = 0 OR c.k = ANY(${backs}) OR s.session_date = (SELECT d FROM y0)`;
  const latest = rows.find((r) => r.k === 0);
  if (!latest) return null;
  const dates = new Map<string, string>(); // period key -> date
  const bySector = new Map<string, LevelRow>();
  for (const r of rows) {
    const row = bySector.get(r.sector) ?? { name: r.sector, now: NaN, past: {} };
    bySector.set(r.sector, row);
    if (r.k === 0) { row.now = r.level; row.stocks = r.n; }
    for (const p of PERIODS) {
      if ((p.back != null && r.k === p.back) || (p.back == null && r.ytd)) {
        row.past[p.key] = r.level;
        dates.set(p.key, r.date);
      }
    }
  }
  const wanted = [latest.date, ...dates.values()];
  const bench = await sql<{ date: string; close: number }[]>`
    SELECT session_date::text AS date, close FROM benchmark_prices
    WHERE symbol = '^GSPC' AND session_date = ANY(${wanted}::date[])`;
  const close = new Map(bench.map((b) => [b.date, b.close]));
  const sp500: LevelRow = { name: "S&P 500", now: close.get(latest.date) ?? NaN, past: {} };
  for (const [key, d] of dates) sp500.past[key as PeriodKey] = close.get(d) ?? null;
  const sectors = [...bySector.values()].filter((r) => Number.isFinite(r.now));
  return sectorTable(latest.date, sp500, sectors);
}
