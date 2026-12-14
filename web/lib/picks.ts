import "server-only";
import { sql } from "@/lib/db";
import { fallbackIndex } from "@/lib/fallback";
import type { PastPick, PickMethod } from "@/lib/pastPick";

export interface Pick {
  date: string;       // UTC date, YYYY-MM-DD
  stockId: number;
  method: PickMethod;
  stored: boolean;    // false: today's row is missing and this is the fallback hash
}

/** Pick dates are UTC dates (SPEC §3.5). */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The stored pick for `date`, or, if the row is missing, the fallback-hash pick: the stock
 * the next `jobs.pick` run will store for that date (SPEC §4.2). Null if nothing is eligible.
 */
export async function getPick(date: string): Promise<Pick | null> {
  const rows = await sql<{ security_id: number; method: PickMethod }[]>`
    SELECT security_id, method FROM stock_of_the_day WHERE pick_date = ${date}`;
  if (rows.length) {
    return { date, stockId: rows[0].security_id, method: rows[0].method, stored: true };
  }
  const eligible = await sql<{ security_id: number }[]>`
    SELECT security_id FROM pick_eligible(${date}::date)`;
  if (!eligible.length) return null;
  const chosen = eligible[fallbackIndex(date, eligible.length)];
  return { date, stockId: chosen.security_id, method: "fallback_hash", stored: false };
}

/** Every pick up to `today`, newest first, with the price move since the pick date. */
export async function getPastPicks(today: string): Promise<PastPick[]> {
  const current = await getPick(today);
  const extraId = current && !current.stored ? current.stockId : null;
  const rows = await sql<{
    pick_date: string; method: PickMethod; stored: boolean; ticker: string; name: string;
    is_active: boolean; delisted_on: string | null; base_date: string | null;
    base_close: number | null; last_date: string | null; last_close: number | null;
  }[]>`
    WITH picks AS (
      SELECT pick_date, security_id, method, true AS stored
      FROM stock_of_the_day WHERE pick_date <= ${today}::date
      UNION ALL
      SELECT ${today}::date, ${extraId}::int, 'fallback_hash', false WHERE ${extraId}::int IS NOT NULL
    )
    SELECT p.pick_date::text, p.method, p.stored, s.ticker, s.name, s.is_active,
           s.delisted_on::text, b.session_date::text AS base_date, b.close AS base_close,
           l.session_date::text AS last_date, l.close AS last_close
    FROM picks p JOIN securities s USING (security_id)
    LEFT JOIN LATERAL (
      SELECT session_date, close FROM daily_prices d
      WHERE d.security_id = p.security_id AND d.session_date < p.pick_date
      ORDER BY session_date DESC LIMIT 1) b ON true
    LEFT JOIN LATERAL (
      SELECT session_date, close FROM daily_prices d
      WHERE d.security_id = p.security_id
      ORDER BY session_date DESC LIMIT 1) l ON true
    ORDER BY p.pick_date DESC`;
  return rows.map((r) => ({
    date: r.pick_date, method: r.method, stored: r.stored, ticker: r.ticker,
    securityName: r.name, active: r.is_active, delistedOn: r.delisted_on,
    baseDate: r.base_date, baseClose: r.base_close, lastDate: r.last_date, lastClose: r.last_close,
  }));
}
