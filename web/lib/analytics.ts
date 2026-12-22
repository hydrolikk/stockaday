// The analytics section's data (SPEC §6.3), as the nightly `jobs.analytics` stores it in
// `analytics_latest`, plus the pure helpers the cards and charts use. Unit-tested.
import type { Point } from "@/lib/ranges";
import type { RatiosMetrics, RatiosSeries } from "@/lib/ratios";
import type { TrendMetrics, TrendPoint } from "@/lib/trend";

type Num = number | null;

export interface EarningsMetrics {
  status: "ok" | "insufficient" | "foreign" | "no_filings";
  n?: number;
  mean_r?: Num; mean_abs_r?: Num; mean_ar?: Num; mean_abs_ar?: Num;
  share_up?: Num; multiple?: Num; normal_mean_abs_r?: Num; // returns as fractions
}

export interface VolatilityMetrics {
  status: "ok" | "insufficient";
  obs: number; sigma: Num; sigma_market: Num;
  beta: Num; rho: Num; r2: Num; beta_obs: number;
}

export interface YtdMetrics {
  status: "ok" | "listed_after" | "no_data" | "no_session_yet";
  y0: string | null; stock: Num; sector: string | null;
  sector_status?: "ok" | "no_sector" | "no_index";
  sector_ytd?: Num; diff_pp?: Num; percentile?: Num; peers?: number; // percentile 0–100
}

export interface DrawdownMetrics {
  status: "ok" | "no_data";
  from?: string; max_dd?: Num; peak?: string | null; trough?: string | null;
  recovery?: string | null; current?: Num;
}

export interface VolumeMetrics {
  status: "ok" | "insufficient";
  sessions: number; spikes: number; explained: number; share_explained: Num;
}

/** [security id, ticker, correlation, sessions compared], most extreme first. */
export type CorrelationPeer = [number, string, number, number];
export interface CorrelationLists { most: CorrelationPeer[]; least: CorrelationPeer[] }

export interface CorrelationMetrics {
  status: "ok" | "insufficient";
  start?: string; end?: string; stocks?: number; min_obs?: number;
  raw?: CorrelationLists;       // daily returns as they are
  adjusted?: CorrelationLists;  // after removing the S&P 500's move (market-model residuals)
}

export interface AnalyticsMetrics {
  earnings: EarningsMetrics;
  volatility: VolatilityMetrics;
  ytd: YtdMetrics;
  drawdown: DrawdownMetrics;
  volume: VolumeMetrics;
  ratios?: RatiosMetrics;                      // metric 6 (§6.4); absent before M9's first run
  correlation?: CorrelationMetrics;            // metric 7; absent before its first run
  trend?: TrendMetrics;                        // metric 8; absent before its first run
}

export interface AnalyticsSeries {
  earnings?: [string, number, number][];       // session, R, R^M
  ytd?: [string, number, number | null][];     // session, stock, sector (100 at Y0)
  drawdown?: [string, number][];               // week's last session, DD
  spikes?: [string, number, number, 0 | 1][];  // session, z, volume, explained
  ratios?: RatiosSeries;
  trend?: TrendPoint[];
}

export interface Analytics {
  asOf: string;
  metrics: AnalyticsMetrics;
  series: AnalyticsSeries;
}

export const ABOUT = {
  earnings: "/about#earnings",
  volatility: "/about#volatility",
  ytd: "/about#ytd",
  drawdown: "/about#drawdown",
  volume: "/about#volume",
  ratios: "/about#ratios",
  correlation: "/about#correlation",
  trend: "/about#price-trend",
} as const;

const ok = (v: Num | undefined): v is number => v != null && Number.isFinite(v);

/** 2.781 -> "2.8×". */
export function formatMultiple(v: Num | undefined): string {
  return ok(v) ? `${v.toFixed(1)}×` : "—";
}

/** 0.19 -> "19.0%" (no sign: for volatility and shares). */
export function formatShare(v: Num | undefined, digits = 1): string {
  return ok(v) ? `${(v * 100).toFixed(digits)}%` : "—";
}

/** -0.2034 -> "−0.20" (true minus sign). */
export function formatRatio(v: Num | undefined, digits = 2): string {
  if (!ok(v)) return "—";
  const s = Math.abs(v).toFixed(digits);
  return Number(s) === 0 ? s : `${v < 0 ? "−" : ""}${s}`;
}

/** 16.9 -> "+16.9 pp". */
export function formatPoints(v: Num | undefined): string {
  if (!ok(v)) return "—";
  const s = Math.abs(v).toFixed(1);
  return Number(s) === 0 ? `${s} pp` : `${v > 0 ? "+" : "−"}${s} pp`;
}

/** Percentile on the job's 0–100 scale: 75 -> "75th", 1 -> "1st", 22 -> "22nd", 13 -> "13th". */
export function formatPercentile(v: Num | undefined): string {
  if (!ok(v)) return "—";
  const n = Math.round(v);
  const last2 = n % 100;
  const suffix = last2 >= 11 && last2 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** Why a card has no number, in words. Null when the card has its numbers. */
export function unavailableReason(card: Exclude<keyof AnalyticsMetrics, "ratios" | "correlation" | "trend">, m: AnalyticsMetrics): string | null {
  switch (card) {
    case "earnings": {
      const e = m.earnings;
      if (e.status === "foreign") return "n/a: foreign filers report on 6-K, which has no earnings item code.";
      if (e.status === "no_filings") return "n/a: no SEC filings for this stock.";
      if (e.status === "insufficient") return `Insufficient data: ${e.n ?? 0} earnings releases with prices; at least 4 are needed.`;
      return null;
    }
    case "volatility":
      return m.volatility.status === "ok" ? null
        : `Insufficient data: ${m.volatility.obs} daily returns in the last year; at least 200 are needed.`;
    case "ytd": {
      const y = m.ytd.status;
      if (y === "no_session_yet") return "n/a: no trading session in the new year yet.";
      if (y === "listed_after") return "n/a: the stock started trading after the start of the year.";
      if (y === "no_data") return "n/a: no price at the start of the year.";
      return null;
    }
    case "drawdown":
      return m.drawdown.status === "ok" ? null : "n/a: no price history.";
    case "volume":
      return m.volume.status === "ok" ? null
        : "Insufficient data: at least 40 earlier sessions are needed to judge a spike.";
  }
}

/** The earnings card's headline, e.g. "Earnings days move this stock 2.8× more than a normal day." */
export function earningsSentence(e: EarningsMetrics): string | null {
  if (e.status !== "ok" || !ok(e.multiple)) return null;
  if (e.multiple >= 0.95 && e.multiple <= 1.05) {
    return "Earnings days move this stock about as much as a normal day.";
  }
  return e.multiple > 1
    ? `Earnings days move this stock ${formatMultiple(e.multiple)} more than a normal day.`
    : `Earnings days move this stock less than a normal day (${formatMultiple(e.multiple)}).`;
}

/**
 * How much the price swung, from volatility alone. Kept apart from beta (betaSentence): a stock can
 * swing far more than the S&P 500 and still follow it only loosely.
 */
export function volatilitySentence(v: VolatilityMetrics): string | null {
  if (!ok(v.sigma) || !ok(v.sigma_market) || v.sigma_market <= 0) return null;
  const ratio = v.sigma / v.sigma_market;
  const lead = "Over the last year this stock\u2019s price swung";
  if (ratio >= 0.9 && ratio <= 1.1) return `${lead} about as much as the S&P 500.`;
  return ratio > 1
    ? `${lead} more than the S&P 500: its volatility was ${formatMultiple(ratio)} the index\u2019s.`
    : `${lead} less than the S&P 500: its volatility was ${formatMultiple(ratio)} the index\u2019s.`;
}

/** How closely it followed the market, from beta alone: the move that went with 1% on the S&P 500. */
export function betaSentence(v: VolatilityMetrics): string | null {
  if (!ok(v.beta)) return null;
  const b = v.beta;
  const share = ok(v.r2) ? ` The market explains ${formatShare(v.r2, 0)} of its daily moves.` : "";
  if (Math.abs(b) < 0.05) return `It barely reacted to the market\u2019s own moves.${share}`;
  const size = `${Math.abs(b).toFixed(2)}%`;
  if (b < 0) {
    return `It tended to move against the market: when the S&P 500 moved 1%, it went about ${size} the other way.${share}`;
  }
  const how = b < 0.8 ? "less sensitive than average to market moves"
    : b <= 1.2 ? "about as sensitive as average to market moves"
      : "more sensitive than average to market moves";
  return `It was ${how}: when the S&P 500 moved 1%, it tended to move about ${size} the same way.${share}`;
}

/**
 * Where each volume spike sits on the price chart: the first chart point on or after the
 * spike's session (on the weekly range, the week's last session). Spikes outside the points'
 * span are left off. Distinct, sorted.
 */
export function spikeTimes(
  spikes: string[], points: Point[], granularity: "daily" | "weekly" = "daily",
): string[] {
  if (points.length === 0) return [];
  let first = points[0][0];
  if (granularity === "weekly") {
    const d = new Date(`${first}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    first = d.toISOString().slice(0, 10);
  }
  const out = new Set<string>();
  for (const s of spikes) {
    if (s < first) continue;
    let lo = 0;
    let hi = points.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid][0] < s) lo = mid + 1;
      else hi = mid;
    }
    if (lo < points.length) out.add(points[lo][0]);
  }
  return [...out].sort();
}

/** A spike row joined with the filings and headlines placed on its session or the one before. */
export interface SpikeRow<E> {
  session: string; z: number; volume: number; explained: boolean; events: E[];
}

/**
 * Joins spikes with events by session date. `previous` maps a session to the session before
 * it (the price calendar), so "t or t−1" crosses weekends and holidays. Newest spike first.
 */
export function spikeRows<E extends { session: string }>(
  spikes: [string, number, number, 0 | 1][], events: E[], previous: Map<string, string>,
): SpikeRow<E>[] {
  const bySession = new Map<string, E[]>();
  for (const e of events) {
    const list = bySession.get(e.session) ?? [];
    list.push(e);
    bySession.set(e.session, list);
  }
  return spikes
    .map(([session, z, volume, explained]) => {
      const prev = previous.get(session);
      const evs = [...(prev ? bySession.get(prev) ?? [] : []), ...(bySession.get(session) ?? [])];
      return { session, z, volume, explained: explained === 1, events: evs };
    })
    .sort((a, b) => b.session.localeCompare(a.session));
}

/** "Nice" axis ticks covering [min, max]: steps of 1, 2, 2.5 or 5 × 10^k. */
export function niceTicks(min: number, max: number, target = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(min / step + 1e-9) * step;
  const end = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 1e-6; v += step) ticks.push(Math.round(v / step) * step);
  return ticks.map((v) => (Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12))));
}

/** Linear scale from a domain to a pixel range. */
export function linear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

/** Index of the data point nearest to x among sorted xs. */
export function nearestIndex(xs: number[], x: number): number {
  if (xs.length === 0) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(xs[lo - 1] - x) <= Math.abs(xs[lo] - x)) return lo - 1;
  return lo;
}
