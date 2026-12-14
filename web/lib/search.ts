// Search ranking for /api/search (SPEC §5.2). Pure, so it is unit-tested; the route loads the
// rows (lib/searchIndex.ts) and calls rankSearch.

export interface SearchRow {
  ticker: string;
  name: string;            // company name, already cleaned with companyName()
  active: boolean;
  delistedOn: string | null;
  dollarVolume: number | null; // average daily volume × last close, for ordering ties
}

export interface SearchResult {
  ticker: string;
  name: string;
  active: boolean;
  delistedOn: string | null;
  href: string;
}

export const MAX_RESULTS = 8;
export const MAX_QUERY = 40;

/** "Coca-Cola Co." -> "coca cola co": words separated by single spaces. */
export function words(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Ticker as typed -> our format: "brk-b", "brk/b", "brk b" -> "BRK.B". */
export function tickerQuery(q: string): string {
  const t = q.trim().toUpperCase().replace(/[\s/-]+/g, ".").replace(/^\.+|\.+$/g, "");
  return /^[A-Z0-9.^]+$/.test(t) ? t : "";
}

/**
 * Tiers: exact ticker, then tickers starting with q, then names with a word starting with q
 * (a multi-word q must match consecutive words). Within a tier: active before delisted, then
 * higher dollar volume, then ticker.
 */
export function rankSearch(rows: SearchRow[], q: string, limit = MAX_RESULTS): SearchResult[] {
  const query = q.slice(0, MAX_QUERY);
  const t = tickerQuery(query);
  const w = words(query);
  if (!t && !w) return [];
  const scored: { row: SearchRow; tier: number }[] = [];
  for (const row of rows) {
    let tier = -1;
    if (t && row.ticker === t) tier = 0;
    else if (t && row.ticker.startsWith(t)) tier = 1;
    else if (w && ` ${words(row.name)}`.includes(` ${w}`)) tier = 2;
    if (tier >= 0) scored.push({ row, tier });
  }
  scored.sort((a, b) =>
    a.tier - b.tier
    || Number(b.row.active) - Number(a.row.active)
    || (b.row.dollarVolume ?? -1) - (a.row.dollarVolume ?? -1)
    || a.row.ticker.localeCompare(b.row.ticker));
  return scored.slice(0, limit).map(({ row }) => ({
    ticker: row.ticker, name: row.name, active: row.active, delistedOn: row.delistedOn,
    href: `/stock/${encodeURIComponent(row.ticker)}`,
  }));
}
