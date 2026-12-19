import "server-only";
import { accountsSql } from "./accountsDb";
import type { Analytics } from "./analytics";
import { sql } from "./db";
import type { Fundamentals } from "./fundamentals";
import {
  type KeyStats, type Stock, getAnalytics, getFundamentals, getKeyStats, getStockById,
} from "./stocks";

// Watchlists (SPEC §5.12), for members: the stocks a player follows (account data, web_app) and
// which of them sit in the comparator. The figures come from the market data (web_ro).

export const MAX_WATCH = 50;
export const MAX_COMPARE = 5;

export interface WatchRow {
  id: number;
  ticker: string;
  name: string;
  sector: string | null;
  active: boolean;
  lastClose: number | null;
  change1d: number | null;
  compared: boolean;
}

/** The member's watchlist, oldest first, with each stock's last close and day change. */
export async function watchlist(userId: string): Promise<WatchRow[]> {
  const mine = await accountsSql()<{ security_id: number; compared: boolean }[]>`
    SELECT security_id, compared FROM watchlist WHERE user_id = ${userId} ORDER BY added_at, security_id`;
  if (!mine.length) return [];
  const ids = mine.map((m) => m.security_id);
  const rows = await sql<{
    security_id: number; ticker: string; name: string; sector: string | null; is_active: boolean;
    last_close: number | null; prev_close: number | null;
  }[]>`
    SELECT s.security_id, s.ticker, s.name, s.sector, s.is_active, p.closes[1] AS last_close, p.closes[2] AS prev_close
    FROM securities s
    LEFT JOIN LATERAL (
      SELECT array_agg(close ORDER BY session_date DESC) AS closes
      FROM (SELECT session_date, close FROM daily_prices WHERE security_id = s.security_id
            ORDER BY session_date DESC LIMIT 2) t
    ) p ON true
    WHERE s.security_id = ANY(${ids})`;
  const byId = new Map(rows.map((r) => [r.security_id, r]));
  return mine.flatMap((m) => {
    const r = byId.get(m.security_id);
    if (!r) return [];
    return [{
      id: r.security_id, ticker: r.ticker, name: r.name, sector: r.sector, active: r.is_active,
      lastClose: r.last_close, compared: m.compared,
      change1d: r.last_close != null && r.prev_close ? r.last_close / r.prev_close - 1 : null,
    }];
  });
}

export async function isWatched(userId: string, securityId: number): Promise<boolean> {
  const [r] = await accountsSql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM watchlist WHERE user_id = ${userId} AND security_id = ${securityId}`;
  return r.n > 0;
}

/**
 * Adds a stock; it also joins the comparator while that has room. Locks the member's row so two
 * adds at once cannot pass the limit. Returns an error message, or null.
 */
export async function addToWatchlist(userId: string, securityId: number): Promise<string | null> {
  return accountsSql().begin(async (tx) => {
    await tx`SELECT 1 FROM app_users WHERE user_id = ${userId} FOR UPDATE`;
    const [c] = await tx<{ n: number; compared: number; has: boolean }[]>`
      SELECT count(*)::int AS n, count(*) FILTER (WHERE compared)::int AS compared,
             bool_or(security_id = ${securityId}) IS TRUE AS has
      FROM watchlist WHERE user_id = ${userId}`;
    if (c.has) return null; // already there: nothing to do
    if (c.n >= MAX_WATCH) return `Your watchlist holds ${MAX_WATCH} stocks. Remove one first.`;
    await tx`
      INSERT INTO watchlist (user_id, security_id, compared)
      VALUES (${userId}, ${securityId}, ${c.compared < MAX_COMPARE})`;
    return null;
  });
}

export async function removeFromWatchlist(userId: string, securityId: number): Promise<void> {
  await accountsSql()`DELETE FROM watchlist WHERE user_id = ${userId} AND security_id = ${securityId}`;
}

/** Puts a watched stock in the comparator or takes it out. Returns an error message, or null. */
export async function setCompared(userId: string, securityId: number, on: boolean): Promise<string | null> {
  return accountsSql().begin(async (tx) => {
    await tx`SELECT 1 FROM app_users WHERE user_id = ${userId} FOR UPDATE`;
    if (on) {
      const [c] = await tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM watchlist
        WHERE user_id = ${userId} AND compared AND security_id <> ${securityId}`;
      if (c.n >= MAX_COMPARE) return `The comparator holds ${MAX_COMPARE} stocks. Take one out first.`;
    }
    const done = await tx`
      UPDATE watchlist SET compared = ${on} WHERE user_id = ${userId} AND security_id = ${securityId}`;
    return done.count ? null : "That stock is not on your watchlist.";
  });
}

export interface Compared {
  stock: Stock;
  stats: KeyStats;
  fundamentals: Fundamentals | null;
  analytics: Analytics | null;
}

/** What the comparator shows for each stock, in the order given. */
export async function comparatorData(ids: number[]): Promise<Compared[]> {
  const all = await Promise.all(ids.slice(0, MAX_COMPARE).map(async (id) => {
    const stock = await getStockById(id);
    if (!stock) return null;
    const [stats, fundamentals, analytics] = await Promise.all([
      getKeyStats(id), getFundamentals(id), getAnalytics(id),
    ]);
    return { stock, stats, fundamentals, analytics };
  }));
  return all.filter((x): x is Compared => x !== null);
}
