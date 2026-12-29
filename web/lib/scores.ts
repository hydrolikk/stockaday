// Risk and outlook (SPEC §6.7): the weekly scores job's output and the words that describe it.
// Members only. Every figure describes the past or what the price implies; none is a rating,
// a price target or a forecast.

import { formatDate, formatPercent } from "@/lib/format";

type Missing = { status: "missing" | "foreign" | "financial" | "insufficient"; missing?: string[] };

export type AltmanScore = Missing | {
  status: "ok"; model: "z" | "z2"; z: number; zone: "safe" | "grey" | "distress";
  safe: number; distress: number; parts: Record<string, number>;
};

export const F_SIGNALS = [
  ["roa_positive", "Profitable (return on assets above 0)"],
  ["cfo_positive", "Operating cash flow above 0"],
  ["roa_up", "Return on assets higher than the year before"],
  ["cfo_above_income", "Operating cash flow above net income"],
  ["leverage_down", "Long-term debt / assets not higher"],
  ["current_ratio_up", "Current ratio higher"],
  ["no_new_shares", "No new shares issued"],
  ["gross_margin_up", "Gross margin higher"],
  ["asset_turnover_up", "Asset turnover higher"],
] as const;
export type FSignal = (typeof F_SIGNALS)[number][0];

export type PiotroskiScore = Missing | {
  status: "ok"; score: number; band: "strong" | "middle" | "weak";
  signals: Record<FSignal, boolean>;
};

export const M_INDICES = [
  ["dsri", "Days' sales in receivables"],
  ["gmi", "Gross margin"],
  ["aqi", "Asset quality"],
  ["sgi", "Sales growth"],
  ["depi", "Depreciation"],
  ["sgai", "SG&A expenses"],
  ["tata", "Total accruals / assets"],
  ["lvgi", "Leverage"],
] as const;
export type MIndex = (typeof M_INDICES)[number][0];

export type BeneishScore = Missing | {
  status: "ok"; m: number; flag: boolean; threshold: number;
  indices: Record<MIndex, number>; neutral: MIndex[];
};

export type MarketRisk = Missing | {
  status: "ok"; obs: number; var95: number; cvar95: number; downside: number;
  sigma_3m: number; sigma_1y: number; regime_ratio: number;
  regime: "calm" | "normal" | "stressed"; worst_day: number;
};

type DcfBase = {
  discount_rate: number; risk_free: number; equity_premium: number; terminal_growth: number;
  years: number; fcf: number | null; ev: number | null;
};
export type ReverseDcf =
  | { status: "financial" | "foreign" }
  | (DcfBase & {
    status: "ok" | "below_range" | "above_range" | "missing" | "negative_fcf" | "negative_ev";
    implied_growth?: number;
  });

export type TrendYear = {
  fy: number; revenue: number | null; growth: number | null; op_margin: number | null;
  net_margin: number | null; fcf: number | null;
};
export type Trend = Missing | {
  status: "ok"; years: TrendYear[]; cagr: number | null;
  pace: "accelerating" | "slowing" | "steady" | null; margin_change: number | null;
};

export const FACTORS = [
  ["value", "Value", "Cheap against earnings, sales, book value and free cash flow"],
  ["quality", "Quality", "Profitable, cash-backed and lightly indebted"],
  ["momentum", "Momentum", "Return over the past year, leaving out the last month"],
  ["low_volatility", "Low volatility", "Calm price over the past year"],
] as const;
export type Factor = (typeof FACTORS)[number][0];

export const FACTOR_PARTS: Record<string, string> = {
  earnings_yield: "Earnings yield",
  sales_yield: "Sales / market cap",
  book_to_market: "Book / market cap",
  fcf_yield: "Free-cash-flow yield",
  gross_profitability: "Gross profit / assets",
  roa: "Return on assets",
  cash_conversion: "(Cash flow − earnings) / assets",
  low_leverage: "Debt / assets (lower ranks higher)",
  momentum_12_1: "12-1 month return",
  low_vol: "1-year volatility (lower ranks higher)",
};

export type FactorScore = { status: "missing" } | {
  status: "ok"; pct: number; peers: number; parts: Record<string, { value: number; pct: number }>;
};

export type PortfolioRow = {
  security_id: number; ticker: string; weight: number; ret: number; vol: number; corr: number;
};
export type PastStats = { ret: number; vol: number; sharpe: number };
export type Portfolio = { status: "insufficient" | "missing"; obs?: number } | {
  status: "ok" | "min_variance"; obs: number; pool: number; risk_free: number;
  rows: PortfolioRow[]; mix: PastStats; alone: PastStats; frontier: [number, number][];
};

type Short = { status: "insufficient" | "missing"; obs?: number };

export type GarchFit = Short | {
  status: "ok"; obs: number; sigma_now: number; sigma_long: number; alpha: number; beta: number;
  persistence: number; half_life: number;
};

export type BetaPath = Short | {
  status: "ok"; obs: number; ols: number; now: number; now_sd: number; low_1y: number;
  high_1y: number; points: [string, number, number][];
};

export type Moves = Short | {
  status: "ok"; obs: number; mean: number; sd: number; skew: number; kurtosis: number;
  edges: number[]; counts: number[]; normal: number[]; big_days: number; big_expected: number;
  worst: [string, number][]; best: [string, number][];
};

type Reward = { ret: number; downside: number; sortino: number; sharpe: number };
export type Sortino = Short | {
  status: "ok"; obs: number; risk_free: number; stock: Reward; market: Reward | null;
};

/** Yearly growth against the worst drop: when it began, ended, and was made up (null: not yet). */
type Drop = {
  cagr: number; drop: number; peak: string; low: string; back: string | null; calmar: number;
};
export type Calmar = Short | { status: "ok"; obs: number; stock: Drop; market: Drop | null };

/** Exposures to the five factors, and alpha per year: [estimate, standard error]. */
export type FamaFrench = Short | {
  status: "ok"; obs: number; start: string; end: string; r2: number; alpha: [number, number];
  exposures: Record<"market" | "size" | "value" | "profitability" | "investment", [number, number]>;
};

/** P/E against its own history (SPEC §6.7): month-end P/E points over up to 5 years. */
export type PeHistory = {
  status: "ok" | "negative_eps" | "stale" | "insufficient" | "missing" | "foreign" | "multi_class";
  basis?: "diluted" | "basic"; months?: number; negative_months?: number; min_months?: number;
  points?: [string, number | null][]; start?: string; median?: number; p10?: number;
  p90?: number; low?: number; high?: number; now?: number; eps_ttm?: number;
  /** The trailing EPS with the first day of each value (missing in scores from before Dec 2026). */
  eps?: [string, number | null][];
  percentile?: number; sector?: string; sector_median?: number;
};

/**
 * The line of the P/E chart, up to the day of the scores: every session's close over the trailing
 * EPS known that day, null while it is a loss. Falls back to the stored month ends and today's P/E
 * when the EPS dates are missing, or no longer fit the closes (a split since the scores).
 */
export function peLine(
  p: PeHistory, daily: readonly (readonly [string, number, ...unknown[]])[], asOf: string,
): [string, number | null][] {
  const months = p.points ?? [];
  const steps = p.eps ?? [];
  const line: [string, number | null][] = [];
  let k = -1;
  for (const [day, close] of daily) {
    if (day > asOf) break;
    while (k + 1 < steps.length && steps[k + 1][0] <= day) k++;
    const eps = k >= 0 ? steps[k][1] : null;
    line.push([day, eps != null && eps > 0 ? close / eps : null]);
  }
  const check = months.findLast(([, v]) => v != null);
  const same = check && line.find(([day]) => day === check[0])?.[1];
  const fits = same != null && Math.abs(same / check![1]! - 1) < 0.02;
  const out = fits ? line
    : p.now != null && months.at(-1)?.[0] !== asOf ? [...months, [asOf, p.now] as [string, number]] : months;
  const first = out.findIndex(([, v]) => v != null);
  return first < 0 ? [] : out.slice(first);
}

export type ScoresDoc = {
  as_of: string;
  period?: { fy0: number; fy0_end: string; ttm_end: string | null };
  altman: AltmanScore; piotroski: PiotroskiScore; beneish: BeneishScore; risk: MarketRisk;
  dcf: ReverseDcf; trend: Trend; factors?: Partial<Record<Factor, FactorScore>>;
  portfolio?: Portfolio; garch?: GarchFit; beta_path?: BetaPath; moves?: Moves;
  pe_history?: PeHistory; sortino?: Sortino; calmar?: Calmar; fama_french?: FamaFrench;
};

export type Scores = { asOf: string; scores: ScoresDoc };

export const SCORES_ABOUT = {
  altman: "/about#altman",
  piotroski: "/about#piotroski",
  beneish: "/about#beneish",
  risk: "/about#market-risk",
  factors: "/about#factors",
  dcf: "/about#reverse-dcf",
  trend: "/about#trend",
  portfolio: "/about#balance",
  beta_path: "/about#beta-path",
  moves: "/about#moves",
  pe_history: "/about#pe-history",
  sortino: "/about#sortino",
  calmar: "/about#calmar",
  fama_french: "/about#fama-french",
} as const;

/** Why a model has no figure, in words; null when it has one. */
export function scoreUnavailable(s: { status: string } | undefined): string | null {
  switch (s?.status) {
    case "ok": case "below_range": case "above_range": return null;
    case "financial":
      return "Not meaningful for banks, insurers and other financial companies: their balance "
        + "sheets work differently.";
    case "foreign": return "Not available: the company files its accounts outside the SEC's US forms.";
    case "insufficient": return "Not enough trading history yet (a year of sessions is needed).";
    case "negative_fcf":
      return "Free cash flow over the latest twelve months is negative, so there is no growth "
        + "rate to solve for.";
    case "negative_ev": return "The company holds more cash than its market value plus debt.";
    default: return "Not enough data in the company's filings.";
  }
}

export const ZONE_LABEL = { safe: "Safe zone", grey: "Grey zone", distress: "Distress zone" };

export function altmanSentence(a: AltmanScore): string | null {
  if (a.status !== "ok") return null;
  const name = a.model === "z" ? "Z" : "Z″";
  const where = a.zone === "safe" ? `above ${a.safe}` : a.zone === "distress"
    ? `below ${a.distress}` : `between ${a.distress} and ${a.safe}`;
  const meaning = a.zone === "safe"
    ? "a profile that has rarely preceded bankruptcy"
    : a.zone === "distress"
      ? "a profile shared by many companies that later went bankrupt"
      : "a mixed profile";
  return `${name} = ${a.z.toFixed(2)}, ${where}: ${meaning}.`;
}

export const BAND_LABEL = { strong: "Strong", middle: "Middle", weak: "Weak" };

export function beneishSentence(b: BeneishScore): string | null {
  if (b.status !== "ok") return null;
  return b.flag
    ? `M = ${b.m.toFixed(2)}, above ${b.threshold}: the year's figures look like those of `
      + "companies that later restated their earnings. It is a reason to read the filing, not "
      + "proof of anything."
    : `M = ${b.m.toFixed(2)}, below ${b.threshold}: nothing in the year's figures looks like `
      + "earnings manipulation.";
}

export const REGIME_LABEL = { calm: "Calmer than usual", normal: "Normal", stressed: "Stressed" };

export function riskSentence(r: MarketRisk): string | null {
  if (r.status !== "ok") return null;
  return `On 1 day in 20 over the last ${Math.round(r.obs / 252)} years, the stock fell by `
    + `${pct(-r.var95)} or more; on those days it fell by ${pct(-r.cvar95)} on average.`;
}

function pct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

/** 0.0734 -> "7.3%", -0.02 -> "−2.0%" (no plus sign: growth rates in sentences). */
export function rate(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v < 0 ? `−${pct(-v, digits)}` : pct(v, digits);
}

export function dcfSentence(d: ReverseDcf, cagr: number | null): string | null {
  if (!("implied_growth" in d) || d.implied_growth == null) return null;
  const g = d.implied_growth;
  let lead: string;
  if (d.status === "below_range") {
    lead = `The price assumes free cash flow shrinks by more than ${rate(-g, 0)} a year`;
  } else if (d.status === "above_range") {
    lead = `The price assumes free cash flow grows by more than ${rate(g, 0)} a year`;
  } else {
    lead = `The price assumes free cash flow ${g < 0 ? "shrinks" : "grows"} by about `
      + `${rate(Math.abs(g))} a year`;
  }
  let out = `${lead} for the next ${d.years} years, then ${rate(d.terminal_growth)} forever.`;
  if (cagr != null) {
    out += ` Revenue grew ${rate(cagr)} a year over the fiscal years shown below.`;
  }
  return out;
}

export function paceSentence(t: Trend): string | null {
  if (t.status !== "ok") return null;
  const parts: string[] = [];
  if (t.pace === "accelerating") parts.push("Revenue growth sped up in the latest year");
  else if (t.pace === "slowing") parts.push("Revenue growth slowed in the latest year");
  else if (t.pace === "steady") parts.push("Revenue growth held steady in the latest year");
  if (t.margin_change != null && Math.abs(t.margin_change) >= 0.005) {
    parts.push(`the operating margin ${t.margin_change > 0 ? "widened" : "narrowed"} by `
      + `${(Math.abs(t.margin_change) * 100).toFixed(1)} points over the period`);
  }
  if (!parts.length) return null;
  const s = parts.join(", and ");
  return `${s}.`;
}

/** A factor percentile in words: 83 -> "Top 20%". */
export function factorWords(p: number): string {
  if (p >= 80) return "Top 20%";
  if (p >= 60) return "Above middle";
  if (p > 40) return "Middle";
  if (p > 20) return "Below middle";
  return "Bottom 20%";
}

export function formatFactorValue(part: string, v: number): string {
  if (part === "momentum_12_1") return formatPercent(v, 1);
  if (part === "low_vol" || part === "low_leverage") return rate(-v);
  return rate(v);
}

/** The lead of the "Stocks that would have balanced it" card, in the past tense. */
export function portfolioSentence(p: Portfolio): string | null {
  if (p.status !== "ok" && p.status !== "min_variance") return null;
  const [stock] = p.rows;
  const years = Math.round(p.obs / 252);
  const lead = `Over the last ${years} years, ${stock.ticker} held with these four stocks in `
    + `these weights, rebalanced daily, would have had a Sharpe ratio of ${p.mix.sharpe.toFixed(2)}, `
    + `against ${p.alone.sharpe.toFixed(2)} for ${stock.ticker} alone, and a volatility of `
    + `${rate(p.mix.vol)} instead of ${rate(p.alone.vol)}.`;
  return p.status === "min_variance"
    ? `${lead} No mix was expected to beat cash, so these are the weights with the lowest `
      + "volatility instead of the best Sharpe ratio."
    : lead;
}

/** GARCH in words: where volatility stands against its usual level, and how fast it returns. */
export function garchSentence(g: GarchFit | undefined): string | null {
  if (!g || g.status !== "ok") return null;
  const ratio = g.sigma_now / g.sigma_long;
  const where = ratio > 1.15 ? "above its usual level of" : ratio < 0.87 ? "below its usual level of"
    : "close to its usual level of";
  const days = Math.max(1, Math.round(g.half_life));
  return `GARCH reads today's volatility at ${rate(g.sigma_now)} a year, ${where} `
    + `${rate(g.sigma_long)}. Past shocks to it faded by half in about ${days} `
    + `${days === 1 ? "session" : "sessions"}.`;
}

export function betaSentence(b: BetaPath): string | null {
  if (b.status !== "ok") return null;
  const beta = (v: number) => v.toFixed(2).replace("-", "−");
  const lo = b.now - 1.96 * b.now_sd, hi = b.now + 1.96 * b.now_sd;
  const with1 = Math.abs(b.now) < 0.05 ? "the stock barely reacted"
    : `the stock tended to move about ${Math.abs(b.now).toFixed(2)}% the ${b.now < 0 ? "other" : "same"} way`;
  return `Lately, when the S&P 500 moved 1%, ${with1} (a beta of ${beta(b.now)}, likely `
    + `between ${beta(lo)} and ${beta(hi)}). Over the past year its beta ranged from `
    + `${beta(b.low_1y)} to ${beta(b.high_1y)}; one regression over the 3 years gives `
    + `${beta(b.ols)}.`;
}

export function movesSentence(m: Moves): string | null {
  if (m.status !== "ok") return null;
  const exp = m.big_expected < 1 ? "less than 1" : `about ${Math.round(m.big_expected)}`;
  const ratio = m.big_expected > 0 ? m.big_days / m.big_expected : 0;
  const lead = `Over the last ${Math.round(m.obs / 252)} years the stock had ${m.big_days} `
    + `${m.big_days === 1 ? "day" : "days"} beyond 3 standard deviations; a normal curve `
    + `expects ${exp}.`;
  if (ratio >= 2) return `${lead} Big surprises came more often than the bell curve suggests.`;
  return lead;
}

const pe = (v: number) => v.toFixed(1);
const monthYear = (iso: string) => formatDate(iso).split(" ").slice(1).join(" ");

/** Today's P/E against the months before, the range, and the sector's median today. */
export function peSentence(p: PeHistory): string | null {
  const sector = p.sector_median != null && p.sector
    ? ` The median P/E in ${p.sector} today is ${pe(p.sector_median)}.` : "";
  if (p.status === "ok" && p.now != null && p.percentile != null && p.start) {
    const share = Math.round(p.percentile);
    const where = share >= 50 ? `higher than in ${share}%` : `lower than in ${100 - share}%`;
    return `At ${pe(p.now)} times the last 12 months' earnings, the P/E is ${where} of the `
      + `months since ${monthYear(p.start)}. Over that time it ranged from ${pe(p.low!)} to `
      + `${pe(p.high!)}, with a median of ${pe(p.median!)}; 8 months in 10 were between `
      + `${pe(p.p10!)} and ${pe(p.p90!)}.${sector}`;
  }
  if ((p.status === "negative_eps" || p.status === "stale") && p.median != null && p.start) {
    const why = p.status === "negative_eps"
      ? "The last four reported quarters add up to a loss, so there is no P/E today."
      : "No quarter has been reported recently enough for a P/E today.";
    return `${why} Since ${monthYear(p.start)}, its median P/E was ${pe(p.median)}.${sector}`;
  }
  return null;
}

export function peUnavailable(p: PeHistory | undefined): string {
  switch (p?.status) {
    case "foreign": return "Not available: the company files its accounts outside the SEC's US forms.";
    case "multi_class": return "Not available for companies with several share classes: earnings per share do not say which class they belong to.";
    case "insufficient": return "Not enough history: at least 2 years of months with positive earnings are needed.";
    default: return "Not available: no quarterly earnings per share in the SEC filings we read.";
  }
}
