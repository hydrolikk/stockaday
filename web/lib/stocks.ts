import "server-only";
import { sql } from "@/lib/db";
import type { Point } from "@/lib/ranges";

export interface Stock {
  id: number;
  ticker: string;
  securityName: string;
  sector: string | null;
  isActive: boolean;
  delistedOn: string | null;
}

export type StockLookup =
  | { kind: "found"; stock: Stock }
  | { kind: "redirect"; ticker: string }
  | { kind: "missing" };

/** Active ticker first; then a delisted one; then a former ticker of a renamed stock. */
export async function findStock(raw: string): Promise<StockLookup> {
  const ticker = decodeURIComponent(raw).trim().toUpperCase();
  if (!/^[A-Z0-9.^-]{1,12}$/.test(ticker)) return { kind: "missing" };
  const rows = await sql<{
    security_id: number; ticker: string; name: string; sector: string | null;
    is_active: boolean; delisted_on: string | null;
  }[]>`
    SELECT security_id, ticker, name, sector, is_active, delisted_on::text
    FROM securities WHERE ticker = ${ticker}
    ORDER BY is_active DESC, delisted_on DESC NULLS FIRST LIMIT 1`;
  if (rows.length) {
    const r = rows[0];
    return {
      kind: "found",
      stock: {
        id: r.security_id, ticker: r.ticker, securityName: r.name, sector: r.sector,
        isActive: r.is_active, delistedOn: r.delisted_on,
      },
    };
  }
  const renamed = await sql<{ ticker: string }[]>`
    SELECT s.ticker FROM ticker_history h JOIN securities s USING (security_id)
    WHERE h.ticker = ${ticker} AND s.ticker <> ${ticker}
    ORDER BY h.valid_from DESC LIMIT 1`;
  return renamed.length ? { kind: "redirect", ticker: renamed[0].ticker } : { kind: "missing" };
}

export interface PriceHistory {
  daily: Point[];
  weekly: Point[]; // full history: stored weekly bars + recent daily bars rolled up to weeks
}

export async function getPriceHistory(id: number): Promise<PriceHistory> {
  const daily = await sql<{ d: string; c: number }[]>`
    SELECT session_date::text AS d, close AS c FROM daily_prices
    WHERE security_id = ${id} ORDER BY session_date`;
  const weekly = await sql<{ d: string; c: number }[]>`
    SELECT week_end::text AS d, close AS c FROM weekly_prices WHERE security_id = ${id}
    UNION ALL
    SELECT max(session_date)::text, (array_agg(close ORDER BY session_date DESC))[1]
    FROM daily_prices WHERE security_id = ${id}
    GROUP BY date_trunc('week', session_date)
    ORDER BY 1`;
  const round = (v: number) => Math.round(v * 10000) / 10000; // float4 noise
  return {
    daily: daily.map((r) => [r.d, round(r.c)]),
    weekly: weekly.map((r) => [r.d, round(r.c)]),
  };
}

export interface KeyStats {
  asOf: string | null;
  lastClose: number | null;
  change1d: number | null;
  latestVolume: number | null;
  avgVolume3m: number | null;
  high52w: number | null;
  low52w: number | null;
}

/** SPEC §6.2. Market cap and P/E come from SEC data in milestone 4. */
export async function getKeyStats(id: number): Promise<KeyStats> {
  const rows = await sql<{
    as_of: string | null; last_close: number | null; prev_close: number | null;
    latest_volume: string | null; avg_volume: string | null;
    high_52w: number | null; low_52w: number | null;
  }[]>`
    WITH recent AS (
      SELECT session_date, close, volume, high, low,
             row_number() OVER (ORDER BY session_date DESC) AS rn
      FROM daily_prices WHERE security_id = ${id}
    ), latest AS (SELECT * FROM recent WHERE rn = 1)
    SELECT (SELECT session_date::text FROM latest) AS as_of,
           (SELECT close FROM latest) AS last_close,
           (SELECT close FROM recent WHERE rn = 2) AS prev_close,
           (SELECT volume FROM latest) AS latest_volume,
           (SELECT round(avg(volume)) FROM recent WHERE rn <= 63) AS avg_volume,
           (SELECT max(high) FROM recent WHERE session_date > (SELECT session_date FROM latest) - 365) AS high_52w,
           (SELECT min(low) FROM recent WHERE session_date > (SELECT session_date FROM latest) - 365) AS low_52w`;
  const r = rows[0];
  const num = (v: string | number | null) => (v == null ? null : Number(v));
  return {
    asOf: r.as_of,
    lastClose: r.last_close,
    change1d: r.last_close != null && r.prev_close ? r.last_close / r.prev_close - 1 : null,
    latestVolume: num(r.latest_volume),
    avgVolume3m: num(r.avg_volume),
    high52w: r.high_52w,
    low52w: r.low_52w,
  };
}
