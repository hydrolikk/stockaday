// Where the price sits (SPEC §6.3, metric 8): the price against its 50-, 150- and 200-day
// averages, the 52-week range and the 12-month return's rank. Pure helpers, unit-tested.
import { formatDate, formatPercent } from "@/lib/format";

type Num = number | null;

export interface TrendMetrics {
  status: "ok" | "insufficient";
  obs: number; min_obs?: number;
  close?: number; ma50?: number; ma150?: number; ma200?: number;
  ma200_change?: number;                // the 200-day average against a month ago
  high_52w?: number; low_52w?: number; below_high?: number; above_low?: number;
  return_12m?: Num; sp500_12m?: Num;    // the S&P 500 without dividends
  rs_percentile?: Num; rs_peers?: number;
  phase?: "up" | "down" | "sideways";
  phase_sessions?: number; phase_since?: string | null;
}

/** [session, price, 50-day, 200-day], weekly over the last year. */
export type TrendPoint = [string, number, number, number];

export const PHASE_LABEL = { up: "Uptrend", down: "Downtrend", sideways: "No clear trend" } as const;

/** 95 sessions -> "about 5 months"; 12 -> "12 sessions"; 300 -> "about 14 months". */
export function sessionsWords(n: number): string {
  if (n < 30) return `${n} session${n === 1 ? "" : "s"}`;
  return `about ${Math.round(n / 21)} months`;
}

const pct = (v: number) => formatPercent(v, 1);
const abs = (v: number) => formatPercent(Math.abs(v), 1).replace("+", "");

/** The phase in words, with how long it has lasted. */
export function phaseSentence(ticker: string, t: TrendMetrics): string {
  const lasted = t.phase_since
    ? `for ${sessionsWords(t.phase_sessions ?? 0)}, since ${formatDate(t.phase_since)}`
    : `for at least ${sessionsWords(t.phase_sessions ?? 0).replace("about ", "")}`;
  const slope = (t.ma200_change ?? 0) >= 0 ? "rising" : "falling";
  if (t.phase === "up") {
    return `${ticker} is in an uptrend ${lasted}: the price is above its 150-day average, `
      + `which is above a rising 200-day average.`;
  }
  if (t.phase === "down") {
    return `${ticker} is in a downtrend ${lasted}: the price is below its 150-day average, `
      + `which is below a falling 200-day average.`;
  }
  const side = (t.close ?? 0) >= (t.ma200 ?? 0) ? "above" : "below";
  return `${ticker} has no clear trend ${lasted}: the price is ${side} a ${slope} 200-day `
    + `average, but the price and its averages do not line up.`;
}

/** The 52-week range and the 12-month return against the S&P 500 and the other stocks. */
export function rangeSentence(t: TrendMetrics): string {
  const parts = [
    t.below_high === 0 ? "It closed at its 52-week high"
      : `It is ${abs(t.below_high ?? 0)} below its 52-week high`,
  ];
  parts[0] += t.above_low === 0 ? " and at its low." : ` and ${abs(t.above_low ?? 0)} above its low.`;
  if (t.return_12m != null) {
    let s = `Over 12 months it returned ${pct(t.return_12m)}`;
    if (t.sp500_12m != null) s += ` (S&P 500 ${pct(t.sp500_12m)})`;
    if (t.rs_percentile != null && t.rs_peers) {
      s += `, more than ${Math.round(t.rs_percentile)}% of the other ${t.rs_peers.toLocaleString("en-US")} stocks we follow`;
    }
    parts.push(`${s}.`);
  }
  return parts.join(" ");
}

/** The price against an average: 0.031 -> "+3.1%". */
export function versus(price: number | undefined, average: number | undefined): string {
  if (price == null || average == null || average <= 0) return "—";
  return pct(price / average - 1);
}
