import type { AnalyticsMetrics } from "./analytics";
import { formatRatio, formatShare } from "./analytics";
import { formatCompact, formatPercent, formatPrice } from "./format";
import { type Fundamentals, fundamentalsCells } from "./fundamentals";
import { type Cell, RATIO_GROUPS, cellText, periodLabel } from "./ratios";

// The comparator on /watchlist (SPEC §5.12): one column per stock, one row per figure. Pure and
// unit-tested; the page passes in what lib/watchlist.ts loads.

export interface CompareInput {
  ticker: string;
  stats: {
    lastClose: number | null; change1d: number | null; high52w: number | null; low52w: number | null;
    avgVolume3m: number | null; asOf: string | null;
  };
  fundamentals: Fundamentals | null;
  metrics: AnalyticsMetrics | null;
}

export interface CompareCell { text: string; why?: string | null; /** A second, smaller line. */ sub?: string }
export interface CompareRow {
  id: string;
  label: string;
  cells: CompareCell[];
  /** Columns holding the best value, when the row has a better side and two or more values. */
  best: number[];
  better?: "higher" | "lower";
}
export interface CompareSection { id: string; label: string; note?: string; rows: CompareRow[] }

type Num = number | null | undefined;
const ok = (v: Num): v is number => v != null && Number.isFinite(v);

/** The columns with the best value; none when fewer than two columns have a number, or all tie. */
export function bestOf(values: Num[], better: "higher" | "lower" | undefined): number[] {
  if (!better) return [];
  const nums = values.filter(ok);
  if (nums.length < 2) return [];
  const top = better === "higher" ? Math.max(...nums) : Math.min(...nums);
  const best = values.flatMap((v, i) => (ok(v) && v === top ? [i] : []));
  return best.length === nums.length ? [] : best;
}

function row(id: string, label: string, values: Num[], text: (v: number) => string,
  better?: "higher" | "lower"): CompareRow {
  return {
    id, label, better, best: bestOf(values, better),
    cells: values.map((v) => ({ text: ok(v) ? text(v) : "—" })),
  };
}

/** The ratio cell of a stock's newest period (the latest twelve months, else the last fiscal year). */
function latestRatio(m: AnalyticsMetrics | null, id: string): Cell | null {
  const r = m?.ratios;
  if (r?.status !== "ok") return null;
  return r.values?.[id]?.[0] ?? null;
}

export function compareSections(stocks: CompareInput[]): CompareSection[] {
  const s = stocks.map((x) => x.stats);
  const f = stocks.map((x) => (x.fundamentals ? fundamentalsCells(x.fundamentals) : null));
  const m = stocks.map((x) => x.metrics);
  const metric = <T>(pick: (a: AnalyticsMetrics) => T | null | undefined) => m.map((a) => (a ? pick(a) ?? null : null));
  const ytd = metric((a) => (a.ytd.status === "ok" ? a.ytd.stock : null));
  const vol = metric((a) => (a.volatility.status === "ok" ? a.volatility.sigma : null));
  const beta = metric((a) => (a.volatility.status === "ok" ? a.volatility.beta : null));
  const dd = metric((a) => (a.drawdown.status === "ok" ? a.drawdown.max_dd : null));
  const ddNow = metric((a) => (a.drawdown.status === "ok" ? a.drawdown.current : null));

  const sections: CompareSection[] = [
    {
      id: "price", label: "Price",
      rows: [
        row("close", "Last close", s.map((x) => x.lastClose), formatPrice),
        row("change", "1 day", s.map((x) => x.change1d), (v) => formatPercent(v)),
        {
          id: "range", label: "52-week range", best: [],
          cells: s.map((x) => ({
            text: ok(x.low52w) && ok(x.high52w) ? `${formatPrice(x.low52w)} – ${formatPrice(x.high52w)}` : "—",
          })),
        },
        row("from-high", "Below 52-week high", s.map((x) => (ok(x.lastClose) && ok(x.high52w) && x.high52w > 0 ? x.lastClose / x.high52w - 1 : null)),
          (v) => formatPercent(v, 1)),
        row("volume", "Average volume (3 months)", s.map((x) => x.avgVolume3m), formatCompact),
      ],
    },
    {
      id: "valuation", label: "Valuation",
      rows: [
        { id: "market-cap", label: "Market cap", best: [], cells: f.map((c) => ({ text: c?.marketCap.value ?? "—", why: c?.marketCap.note })) },
        { id: "pe", label: "P/E (TTM)", best: [], cells: f.map((c) => ({ text: c?.pe.value ?? "—", why: c?.pe.note })) },
        row("eps", "EPS (TTM)", stocks.map((x) => x.fundamentals?.epsTtm), (v) => formatPrice(v)),
      ],
    },
    {
      id: "performance", label: "Performance and risk",
      rows: [
        row("ytd", "Year to date", ytd, (v) => formatPercent(v, 1), "higher"),
        row("volatility", "Volatility (1 year)", vol, (v) => formatShare(v), "lower"),
        row("beta", "Beta", beta, (v) => formatRatio(v)),
        row("max-dd", "Maximum drawdown", dd, (v) => formatPercent(v, 1), "higher"),
        row("dd-now", "Current drawdown", ddNow, (v) => formatPercent(v, 1), "higher"),
      ],
    },
  ];

  // Financial ratios: the newest period of each stock, which can differ between stocks.
  const periods = m.map((a) => {
    const p = a?.ratios?.status === "ok" ? a.ratios.periods?.[0] : undefined;
    return p ? periodLabel(p.kind, p.end, p.fiscal_year) : null;
  });
  if (periods.some((p) => p)) {
    sections.push({
      id: "period", label: "Financial ratios",
      note: "From SEC filings: the latest twelve months where reported, else the last fiscal year.",
      rows: [{ id: "period", label: "Period", best: [], cells: periods.map((p) => (p ? { text: p[0], sub: p[1] } : { text: "No ratios" })) }],
    });
    for (const g of RATIO_GROUPS) {
      const rows = g.ratios.flatMap((r): CompareRow[] => {
        const cells = m.map((a) => latestRatio(a, r.id));
        if (!cells.some((c) => c && c[1] !== "na")) return []; // nothing to compare
        const values = cells.map((c) => (c && c[1] === "ok" ? c[0] : null));
        return [{
          id: r.id, label: r.label, better: r.better, best: bestOf(values, r.better),
          cells: cells.map((c) => (c ? cellText(c, r.format) : { text: "—", why: null })),
        }];
      });
      if (rows.length) sections.push({ id: g.id, label: g.label, rows });
    }
  }
  return sections;
}
