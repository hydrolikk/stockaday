import { describe, expect, it } from "vitest";
import type { AnalyticsMetrics } from "@/lib/analytics";
import { type CompareInput, bestOf, compareSections } from "@/lib/compare";
import type { Fundamentals } from "@/lib/fundamentals";

const fundamentals: Fundamentals = {
  asOf: "2026-12-11", status: "ok", marketCap: 303_500_000_000, peTtm: 20.76, epsTtm: 3.4,
  epsBasis: "diluted", shares: 4_301_902_335, sharesAsOf: "2026-10-26", reportForm: "10-Q",
  reportFiled: "2026-10-28",
};

function metrics(over: { ytd?: number; sigma?: number; maxDd?: number; roe?: number | null } = {}): AnalyticsMetrics {
  return {
    earnings: { status: "insufficient" },
    volatility: { status: "ok", obs: 250, sigma: over.sigma ?? 0.2, sigma_market: 0.15, beta: 0.8, rho: 0.5, r2: 0.25, beta_obs: 250 },
    ytd: { status: "ok", y0: "2025-12-31", stock: over.ytd ?? 0.1, sector: null },
    drawdown: { status: "ok", max_dd: over.maxDd ?? -0.2, current: -0.05 },
    volume: { status: "ok", sessions: 250, spikes: 0, explained: 0, share_explained: null },
    ratios: {
      status: "ok",
      periods: [{ kind: "TTM", end: "2026-09-30", fiscal_year: 2026 }],
      values: {
        roe: [[over.roe === undefined ? 0.3 : over.roe, over.roe === null ? "na" : "ok", null]],
        days_payable: [[40, "ok", null]],
        quick_ratio: [[null, "na", "No inventory"]],
      },
    },
  };
}

const stock = (ticker: string, m: AnalyticsMetrics | null, f: Fundamentals | null = fundamentals): CompareInput => ({
  ticker,
  stats: { lastClose: 70.55, change1d: 0.012, high52w: 74, low52w: 60, avgVolume3m: 15_200_000, asOf: "2026-12-11" },
  fundamentals: f, metrics: m,
});

const row = (sections: ReturnType<typeof compareSections>, id: string) =>
  sections.flatMap((s) => s.rows).find((r) => r.id === id);

describe("bestOf", () => {
  it("marks the best column", () => {
    expect(bestOf([1, 3, 2], "higher")).toEqual([1]);
    expect(bestOf([1, 3, 2], "lower")).toEqual([0]);
  });
  it("marks ties, skips missing values, and marks nothing when all tie or there is no side", () => {
    expect(bestOf([3, null, 3, 1], "higher")).toEqual([0, 2]);
    expect(bestOf([2, 2], "higher")).toEqual([]);
    expect(bestOf([5, null], "higher")).toEqual([]);
    expect(bestOf([1, 2], undefined)).toEqual([]);
  });
});

describe("compareSections", () => {
  it("has one cell per stock in every row", () => {
    const s = compareSections([stock("KO", metrics()), stock("META", metrics({ ytd: 0.3 })), stock("OLDCO", null, null)]);
    for (const r of s.flatMap((x) => x.rows)) expect(r.cells).toHaveLength(3);
    expect(s.map((x) => x.id)).toEqual(["price", "valuation", "performance", "period", "profitability", "activity"]);
  });

  it("formats prices, valuation and performance", () => {
    const s = compareSections([stock("KO", metrics()), stock("OLDCO", null, null)]);
    expect(row(s, "close")?.cells[0].text).toBe("$70.55");
    expect(row(s, "range")?.cells[0].text).toBe("$60.00 – $74.00");
    expect(row(s, "market-cap")?.cells[0].text).toBe("$303.5B");
    expect(row(s, "pe")?.cells[0].text).toBe("20.8");
    expect(row(s, "pe")?.cells[1].text).toBe("—");
    expect(row(s, "ytd")?.cells.map((c) => c.text)).toEqual(["+10.0%", "—"]);
    expect(row(s, "period")?.cells).toEqual([{ text: "Latest (TTM)", sub: "12 months to Sep 2026" }, { text: "No ratios" }]);
  });

  it("marks the best value where one side is better", () => {
    const s = compareSections([
      stock("KO", metrics({ ytd: 0.1, sigma: 0.3, maxDd: -0.1, roe: 0.2 })),
      stock("META", metrics({ ytd: 0.4, sigma: 0.2, maxDd: -0.4, roe: 0.5 })),
    ]);
    expect(row(s, "ytd")?.best).toEqual([1]);
    expect(row(s, "volatility")?.best).toEqual([1]);
    expect(row(s, "max-dd")?.best).toEqual([0]);
    expect(row(s, "roe")?.best).toEqual([1]);
    expect(row(s, "beta")?.best).toEqual([]);
    expect(row(s, "days_payable")?.best).toEqual([]); // no better side
  });

  it("leaves out ratios no stock has, and shows n/a with its reason", () => {
    const s = compareSections([stock("KO", metrics()), stock("META", metrics({ roe: null }))]);
    expect(row(s, "quick_ratio")).toBeUndefined();
    expect(row(s, "roe")?.cells[1].text).toBe("n/a");
    expect(row(s, "roe")?.best).toEqual([]);
  });

  it("has no ratio sections when no stock has ratios", () => {
    const s = compareSections([stock("OLDCO", null, null)]);
    expect(s.map((x) => x.id)).toEqual(["price", "valuation", "performance"]);
  });
});
