// The market page (SPEC §5.14): breadth (SPEC §6.9) and sector performance from the nightly
// analytics job. Pure helpers here; the queries are in lib/marketData.ts. Unit-tested.
import { formatDate, formatPercent } from "@/lib/format";

export interface BreadthRow {
  date: string; stocks: number; n50: number; above50: number; n200: number; above200: number;
  nHl: number; newHighs: number; newLows: number; advancers: number; decliners: number;
  unchanged: number;
}

export const share = (part: number, whole: number): number | null =>
  whole > 0 ? part / whole : null;

const pct0 = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);

/** Without the sessions for which most stocks have no price (the provider can be days late):
 *  fewer than half of the usual number. The same rule as jobs/analytics/service.py. */
export function wellCovered(rows: BreadthRow[]): BreadthRow[] {
  const counts = rows.map((r) => r.stocks).sort((a, b) => a - b);
  const usual = counts[Math.floor(counts.length / 2)] ?? 0;
  return rows.filter((r) => r.stocks * 2 >= usual);
}

/** The latest session in one sentence, with the 200-day share a month (21 sessions) before. */
export function breadthSentence(rows: BreadthRow[]): string | null {
  if (!rows.length) return null;
  const last = rows[rows.length - 1];
  const before = rows.length > 21 ? rows[rows.length - 22] : null;
  const now200 = share(last.above200, last.n200);
  let s = `On ${formatDate(last.date)}, ${pct0(now200)} of the stocks we follow closed above `
    + `their 200-day average`;
  if (before) s += ` (${pct0(share(before.above200, before.n200))} a month earlier)`;
  s += ` and ${pct0(share(last.above50, last.n50))} above their 50-day average. `
    + `${last.newHighs.toLocaleString("en-US")} closed at a 52-week high and `
    + `${last.newLows.toLocaleString("en-US")} at a 52-week low; `
    + `${last.advancers.toLocaleString("en-US")} rose and ${last.decliners.toLocaleString("en-US")} fell.`;
  return s;
}

/** Sessions back for each column; "ytd" uses the last session of the previous year.
 *  Phones show the short labels, so that every column fits. */
export const PERIODS = [
  { key: "m1", label: "1 month", short: "1M", back: 21 },
  { key: "m3", label: "3 months", short: "3M", back: 63 },
  { key: "m6", label: "6 months", short: "6M", back: 126 },
  { key: "y1", label: "12 months", short: "1Y", back: 252 },
  { key: "ytd", label: "Year to date", short: "YTD", back: null },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export interface LevelRow {
  name: string;                                  // a sector, or "S&P 500"
  now: number;
  past: Partial<Record<PeriodKey, number | null>>; // level at the start of each period
  stocks?: number;                               // constituents on the latest session
}

export interface SectorTable {
  date: string;
  sp500: Record<PeriodKey, number | null>;
  sectors: { name: string; stocks: number | null; returns: Record<PeriodKey, number | null> }[];
}

function returns(row: LevelRow): Record<PeriodKey, number | null> {
  const out = {} as Record<PeriodKey, number | null>;
  for (const p of PERIODS) {
    const base = row.past[p.key];
    out[p.key] = base != null && base > 0 && Number.isFinite(row.now) ? row.now / base - 1 : null;
  }
  return out;
}

/** Returns per period, sectors sorted by their 3-month return, best first. */
export function sectorTable(date: string, sp500: LevelRow, sectors: LevelRow[]): SectorTable {
  // A sector with no stock left (all delisted) has a flat index: leave it out.
  const rows = sectors.filter((r) => r.stocks !== 0)
    .map((r) => ({ name: r.name, stocks: r.stocks ?? null, returns: returns(r) }));
  rows.sort((a, b) => (b.returns.m3 ?? -Infinity) - (a.returns.m3 ?? -Infinity));
  return { date, sp500: returns(sp500), sectors: rows };
}

/** How far a sector is ahead of (+) or behind (−) the S&P 500, as a heat level from −3 to 3. */
export function heat(ret: number | null, market: number | null): number {
  if (ret == null || market == null) return 0;
  const d = (ret - market) * 100;
  const a = Math.abs(d);
  const level = a < 1 ? 0 : a < 3 ? 1 : a < 7 ? 2 : 3;
  return d < 0 ? -level : level;
}

/** The cell's tooltip: "+4.2%, 1.3 points ahead of the S&P 500 (+2.9%)". */
export function cellTitle(ret: number | null, market: number | null): string {
  if (ret == null) return "Not enough history";
  if (market == null) return formatPercent(ret, 1);
  const d = (ret - market) * 100;
  const side = Math.abs(d) < 0.05 ? "level with" : d > 0 ? `${d.toFixed(1)} points ahead of`
    : `${Math.abs(d).toFixed(1)} points behind`;
  return `${formatPercent(ret, 1)}, ${side} the S&P 500 (${formatPercent(market, 1)})`;
}
