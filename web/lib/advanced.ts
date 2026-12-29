// The words of "Advanced analytics" (SPEC §6.7): the Sortino and Calmar ratios and the five
// Fama-French factors, for readers who have never met them. All of it describes the past.

import { formatDate } from "@/lib/format";
import { type Calmar, type FamaFrench, type Sortino, rate } from "@/lib/scores";

/** 1.563 -> "1.56", -0.4 -> "−0.40". */
export const ratio = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toFixed(2).replace("-", "−");

const signed = (v: number) => `${v > 0 ? "+" : ""}${rate(v)}`;

/** Two ratios this close say the same thing. */
const CLOSE = 0.1;

export function sortinoSentence(s: Sortino): string | null {
  if (s.status !== "ok") return null;
  const mine = s.stock.sortino, index = s.market?.sortino;
  if (mine <= 0) {
    return "The stock earned less than cash would have, so the ratio is below 0: holders were not "
      + "paid for its falls.";
  }
  const lead = `For each 1% of downside swings, the stock earned ${ratio(mine)}% above cash`;
  if (index == null) return `${lead}.`;
  const verdict = Math.abs(mine - index) < CLOSE ? "about as well paid"
    : mine > index ? "better paid" : "less well paid";
  return `${lead}; the S&P 500, ${ratio(index)}%. Its holders were ${verdict} for the falls they `
    + `sat through ${verdict.startsWith("about") ? "as" : "than"} the index's.`;
}

export function calmarSentence(c: Calmar): string | null {
  if (c.status !== "ok") return null;
  const { cagr, drop, peak, low, back, calmar } = c.stock;
  const fell = `its worst drop was ${rate(-drop)}, from ${formatDate(peak)} to ${formatDate(low)}`;
  const since = back ? `It was back at its old high on ${formatDate(back)}.`
    : "It has not been back at that high since.";
  if (cagr <= 0) {
    return `The stock lost ${rate(-cagr)} a year, and ${fell}. ${since} The ratio is below 0: there `
      + "was no gain to set against the drop.";
  }
  const index = c.market ? `, against ${ratio(c.market.calmar)}% for the S&P 500` : "";
  return `The stock gained ${rate(cagr)} a year, and ${fell}. ${since} That is ${ratio(calmar)}% of `
    + `yearly gain for each 1% of the drop${index}.`;
}

export const FF_FACTORS = [
  ["market", "Market", "All US stocks together"],
  ["size", "Size", "Small companies against large ones"],
  ["value", "Value", "Cheap stocks against expensive ones"],
  ["profitability", "Profitability", "Very profitable companies against weak ones"],
  ["investment", "Investment", "Companies that expand slowly against fast ones"],
] as const;
export type FfFactor = (typeof FF_FACTORS)[number][0];

const KIND: Record<Exclude<FfFactor, "market">, [plus: string, minus: string]> = {
  size: ["Like small companies", "Like large companies"],
  value: ["Like cheap stocks", "Like expensive (growth) stocks"],
  profitability: ["Like very profitable companies", "Like companies with thin or no profits"],
  investment: ["Like companies that expand slowly", "Like companies that expand fast"],
};
const Z95 = 1.96;
/** An exposure under this is too small to matter, however sure it is. */
const SMALL = 0.1;

/** Where the exposure likely lies: 95%. */
export function likelyRange([estimate, se]: readonly [number, number]): [number, number] {
  return [estimate - Z95 * se, estimate + Z95 * se];
}

/** Not when 0 is within the likely range, nor when the exposure is tiny. */
function clearLink(exposure: readonly [number, number]): boolean {
  const [lo, hi] = likelyRange(exposure);
  return (lo > 0 || hi < 0) && Math.abs(exposure[0]) >= SMALL;
}

/** Which kind of stock it has moved like, factor by factor. */
export function exposureWords(factor: FfFactor, exposure: readonly [number, number]): string {
  if (!clearLink(exposure)) return "No clear link";
  const [lo, hi] = likelyRange(exposure);
  const [b] = exposure;
  if (factor === "market") {
    return b < 0 ? "Tends to go the other way"
      : lo > 1 ? "Reacts more than most" : hi < 1 ? "Reacts less than most" : "Reacts like most";
  }
  return KIND[factor][b > 0 ? 0 : 1];
}

const COMPANY: Record<Exclude<FfFactor, "market">, [plus: string, minus: string]> = {
  size: ["small", "large"],
  value: ["cheaply priced", "highly priced"],
  profitability: ["very profitable", "barely profitable"],
  investment: ["slowly expanding", "fast expanding"],
};

/** The kind of company it has moved like, then how much the factors share of its moves, then alpha. */
export function famaFrenchSentence(f: FamaFrench): string | null {
  if (f.status !== "ok") return null;
  const kinds = (Object.keys(COMPANY) as (keyof typeof COMPANY)[])
    .filter((k) => clearLink(f.exposures[k]))
    .map((k) => COMPANY[k][f.exposures[k][0] > 0 ? 0 : 1]);
  const kind = kinds.length
    ? `The stock has moved like ${kinds.join(", ").replace(/, ([^,]+)$/, " and $1")} companies.`
    : "The stock has not moved like any one kind of company.";
  const [lo, hi] = likelyRange(f.alpha);
  return `${kind} Together, the five factors explain ${rate(f.r2, 0)} of its daily moves; the rest was `
    + "its own: company news, its industry, chance. The return they leave unexplained, called alpha, "
    + `was ${signed(f.alpha[0])} a year, likely between ${signed(lo)} and ${signed(hi)}: `
    + (lo > 0 || hi < 0
      ? `${f.alpha[0] > 0 ? "more" : "worse"} than luck usually explains, though about 1 stock in `
        + "20 looks this way by chance."
      : "too wide a range to tell it from luck.");
}
