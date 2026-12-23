import "server-only";
import { sql } from "@/lib/db";
import { companyName } from "@/lib/names";
import type { SearchRow } from "@/lib/search";

// Every stock we have ever listed is ~6,000 short rows: load them once an hour and rank in
// memory (lib/search.ts). The nightly data changes once a day, so an hour is fresh enough.
const TTL_MS = 60 * 60 * 1000;
let cache: { at: number; rows: Promise<SearchRow[]> } | null = null;

async function load(): Promise<SearchRow[]> {
  // One row per ticker, as /stock/[ticker] resolves it: the active stock, else the most
  // recently delisted one.
  const rows = await sql<{
    ticker: string; name: string; is_active: boolean; delisted_on: string | null;
    dollar_volume: number | null;
  }[]>`
    SELECT DISTINCT ON (s.ticker) s.ticker, s.name, s.is_active, s.delisted_on::text,
           k.avg_volume_3m::float8 * k.last_close AS dollar_volume
    FROM securities s LEFT JOIN key_stats k USING (security_id)
    ORDER BY s.ticker, s.is_active DESC, s.delisted_on DESC NULLS FIRST`;
  return rows.map((r) => ({
    ticker: r.ticker, name: companyName(r.name), active: r.is_active,
    delistedOn: r.delisted_on, dollarVolume: r.dollar_volume,
  }));
}

export function searchRows(now = Date.now()): Promise<SearchRow[]> {
  if (!cache || now - cache.at > TTL_MS) {
    const rows = load();
    cache = { at: now, rows };
    rows.catch(() => { cache = null; }); // retry on the next request
  }
  return cache.rows;
}
