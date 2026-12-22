import { describe, expect, it } from "vitest";
import {
  betaSentence, garchSentence, movesSentence, portfolioSentence,
  type BeneishScore, type ReverseDcf, altmanSentence, beneishSentence, dcfSentence, factorWords, formatFactorValue,
  paceSentence, rate, riskSentence, scoreUnavailable,
} from "@/lib/scores";

const base = {
  discount_rate: 0.0595, risk_free: 0.043, equity_premium: 0.05, terminal_growth: 0.025,
  years: 10, fcf: 100, ev: 2000,
};

describe("risk and outlook words", () => {
  it("rates", () => {
    expect(rate(0.0734)).toBe("7.3%");
    expect(rate(-0.02)).toBe("−2.0%");
    expect(rate(null)).toBe("—");
  });

  it("altman zones", () => {
    const z = { status: "ok", model: "z", z: 1.5, zone: "distress", safe: 2.99, distress: 1.81, parts: {} } as const;
    expect(altmanSentence(z)).toBe("Z = 1.50, below 1.81: a profile shared by many companies that later went bankrupt.");
    expect(altmanSentence({ ...z, model: "z2", z: 2, zone: "grey", safe: 2.6, distress: 1.1 }))
      .toBe("Z″ = 2.00, between 1.1 and 2.6: a mixed profile.");
    expect(altmanSentence({ status: "financial" })).toBeNull();
  });

  it("beneish flag never claims a finding", () => {
    const m: BeneishScore = {
      status: "ok", m: -1.2, flag: true, threshold: -1.78, indices: {} as never, neutral: [],
    };
    expect(beneishSentence(m)).toContain("not proof");
    expect(beneishSentence({ ...m, m: -2.5, flag: false } as BeneishScore)).toContain("nothing in the year's figures");
  });

  it("risk sentence", () => {
    expect(riskSentence({
      status: "ok", obs: 756, var95: -0.0152, cvar95: -0.0231, downside: 0.11, sigma_3m: 0.1,
      sigma_1y: 0.15, regime_ratio: 0.7, regime: "calm", worst_day: -0.05,
    })).toBe("On 1 day in 20 over the last 3 years, the stock fell by 1.5% or more; on those days it fell by 2.3% on average.");
  });

  it("reverse DCF sentences", () => {
    const ok: ReverseDcf = { status: "ok", implied_growth: 0.0612, ...base };
    expect(dcfSentence(ok, 0.0413)).toBe(
      "The price assumes free cash flow grows by about 6.1% a year for the next 10 years, then 2.5% forever. "
      + "Revenue grew 4.1% a year over the fiscal years shown below.",
    );
    expect(dcfSentence({ ...ok, implied_growth: -0.03 }, null)).toContain("shrinks by about 3.0% a year");
    expect(dcfSentence({ ...ok, status: "above_range", implied_growth: 1 }, null))
      .toContain("grows by more than 100% a year");
    expect(dcfSentence({ ...ok, status: "below_range", implied_growth: -0.5 }, null))
      .toContain("shrinks by more than 50% a year");
    expect(dcfSentence({ status: "negative_fcf", ...base }, null)).toBeNull();
    expect(dcfSentence({ status: "financial" }, null)).toBeNull();
  });

  it("unavailable reasons", () => {
    expect(scoreUnavailable({ status: "ok" })).toBeNull();
    expect(scoreUnavailable({ status: "above_range" })).toBeNull();
    expect(scoreUnavailable({ status: "financial" })).toMatch(/banks/);
    expect(scoreUnavailable({ status: "foreign" })).toMatch(/outside the SEC/);
    expect(scoreUnavailable({ status: "insufficient" })).toMatch(/trading history/);
    expect(scoreUnavailable({ status: "missing" })).toMatch(/Not enough data/);
    expect(scoreUnavailable(undefined)).toMatch(/Not enough data/);
  });

  it("pace", () => {
    expect(paceSentence({ status: "ok", years: [], cagr: 0.04, pace: "slowing", margin_change: 0.043 }))
      .toBe("Revenue growth slowed in the latest year, and the operating margin widened by 4.3 points over the period.");
    expect(paceSentence({ status: "ok", years: [], cagr: null, pace: null, margin_change: 0.001 })).toBeNull();
  });

  it("factor words and values", () => {
    expect(factorWords(86.5)).toBe("Top 20%");
    expect(factorWords(60)).toBe("Above middle");
    expect(factorWords(50)).toBe("Middle");
    expect(factorWords(38)).toBe("Below middle");
    expect(factorWords(5)).toBe("Bottom 20%");
    expect(formatFactorValue("low_vol", -0.158)).toBe("15.8%");
    expect(formatFactorValue("low_leverage", -0.402)).toBe("40.2%");
    expect(formatFactorValue("momentum_12_1", 0.094)).toBe("+9.4%");
    expect(formatFactorValue("earnings_yield", 0.0412)).toBe("4.1%");
  });
});

describe("stocks that would have balanced it", () => {
  const base = {
    obs: 756, pool: 299, risk_free: 0.043, frontier: [] as [number, number][],
    rows: [{ security_id: 1, ticker: "KO", weight: 0.3, ret: 0.07, vol: 0.16, corr: 1 }],
    mix: { ret: 0.15, vol: 0.14, sharpe: 0.81 }, alone: { ret: 0.07, vol: 0.16, sharpe: 0.18 },
  };
  it("compares the mix with the stock alone, in the past tense", () => {
    expect(portfolioSentence({ status: "ok", ...base })).toBe(
      "Over the last 3 years, KO held with these four stocks in these weights, rebalanced daily, "
      + "would have had a Sharpe ratio of 0.81, against 0.18 for KO alone, and a volatility of "
      + "14.0% instead of 16.0%.",
    );
  });
  it("says when the weights are the calmest ones instead", () => {
    expect(portfolioSentence({ status: "min_variance", ...base })).toContain("lowest volatility");
  });
  it("has nothing to say without a mix", () => {
    expect(portfolioSentence({ status: "insufficient", obs: 120 })).toBeNull();
  });
});

describe("how the stock moves", () => {
  it("places today's GARCH volatility against its usual level", () => {
    const g = { status: "ok" as const, obs: 756, sigma_now: 0.30, sigma_long: 0.20, alpha: 0.08,
      beta: 0.9, persistence: 0.98, half_life: 34.3 };
    expect(garchSentence(g)).toBe("GARCH reads today's volatility at 30.0% a year, above its "
      + "usual level of 20.0%. Past shocks to it faded by half in about 34 sessions.");
    expect(garchSentence({ ...g, sigma_now: 0.15 })).toContain("below its usual level");
    expect(garchSentence({ ...g, sigma_now: 0.21 })).toContain("close to its usual level");
    expect(garchSentence({ status: "insufficient", obs: 100 })).toBeNull();
    expect(garchSentence(undefined)).toBeNull();
  });
  it("gives the beta with its likely range, never below 0", () => {
    const b = { status: "ok" as const, obs: 756, ols: 1.05, now: 0.2, now_sd: 0.15, low_1y: 0.1,
      high_1y: 0.9, points: [] };
    expect(betaSentence(b)).toContain("when the S&P 500 moved 1%, the stock tended to move about 0.20% the same way "
      + "(a beta of 0.20, likely between −0.09 and 0.49)");
    expect(betaSentence(b)).toContain("one regression over the 3 years gives 1.05");
  });
  it("only calls tails fat when big days came at least twice as often", () => {
    const m = { status: "ok" as const, obs: 756, mean: 0, sd: 0.01, skew: 0, kurtosis: 0,
      edges: [], counts: [], normal: [], big_days: 3, big_expected: 2.0, worst: [], best: [] };
    expect(movesSentence(m)).toBe("Over the last 3 years the stock had 3 days beyond 3 standard "
      + "deviations; a normal curve expects about 2.");
    expect(movesSentence({ ...m, big_days: 9 })).toContain("more often than the bell curve");
    expect(movesSentence({ ...m, big_days: 1, big_expected: 0.4 })).toContain("1 day beyond");
  });
});
