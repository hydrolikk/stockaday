import { describe, expect, it } from "vitest";
import {
  type AnalyticsMetrics, betaSentence, earningsSentence, formatMultiple, formatPercentile,
  formatPoints, formatRatio, formatShare, linear, nearestIndex, niceTicks, spikeRows, spikeTimes,
  unavailableReason, volatilitySentence,
} from "@/lib/analytics";
import type { Point } from "@/lib/ranges";

const metrics = (over: Partial<AnalyticsMetrics> = {}): AnalyticsMetrics => ({
  earnings: { status: "ok", n: 12, multiple: 2.4 },
  volatility: { status: "ok", obs: 252, sigma: 0.2, sigma_market: 0.15, beta: 0.5, rho: 0.5, r2: 0.25, beta_obs: 252 },
  ytd: { status: "ok", y0: "2025-12-31", stock: 0.1, sector: "Energy" },
  drawdown: { status: "ok" },
  volume: { status: "ok", sessions: 252, spikes: 0, explained: 0, share_explained: null },
  ...over,
});

describe("formatting", () => {
  it("formats multiples, shares, ratios and points", () => {
    expect(formatMultiple(2.781)).toBe("2.8×");
    expect(formatMultiple(null)).toBe("—");
    expect(formatShare(0.19)).toBe("19.0%");
    expect(formatShare(0.0103, 2)).toBe("1.03%");
    expect(formatRatio(-0.2034)).toBe("−0.20");
    expect(formatRatio(0.004)).toBe("0.00");
    expect(formatPoints(16.94)).toBe("+16.9 pp");
    expect(formatPoints(-3.04)).toBe("−3.0 pp");
    expect(formatPoints(0.01)).toBe("0.0 pp");
  });

  it("formats percentiles on the job's 0-100 scale with English ordinals", () => {
    expect(formatPercentile(75)).toBe("75th");
    expect(formatPercentile(100)).toBe("100th");
    expect(formatPercentile(1)).toBe("1st");
    expect(formatPercentile(22)).toBe("22nd");
    expect(formatPercentile(43)).toBe("43rd");
    expect(formatPercentile(11.6)).toBe("12th");
    expect(formatPercentile(13)).toBe("13th");
    expect(formatPercentile(111)).toBe("111th");
    expect(formatPercentile(null)).toBe("—");
  });
});

describe("card text", () => {
  it("explains every n/a status", () => {
    expect(unavailableReason("earnings", metrics({ earnings: { status: "foreign" } }))).toMatch(/6-K/);
    expect(unavailableReason("earnings", metrics({ earnings: { status: "insufficient", n: 3 } })))
      .toMatch(/3 earnings releases/);
    expect(unavailableReason("ytd", metrics({ ytd: { status: "no_session_yet", y0: null, stock: null, sector: null } })))
      .toMatch(/new year/);
    expect(unavailableReason("ytd", metrics({ ytd: { status: "listed_after", y0: null, stock: null, sector: null } })))
      .toMatch(/after the start/);
    for (const card of ["earnings", "volatility", "ytd", "drawdown", "volume"] as const) {
      expect(unavailableReason(card, metrics())).toBeNull();
    }
  });

  it("reads the earnings multiple and beta in words", () => {
    expect(earningsSentence({ status: "ok", multiple: 2.4 })).toBe(
      "Earnings days move this stock 2.4× more than a normal day.");
    expect(earningsSentence({ status: "ok", multiple: 1.02 })).toMatch(/about as much/);
    expect(earningsSentence({ status: "ok", multiple: 0.7 })).toMatch(/less than a normal day/);
    expect(earningsSentence({ status: "insufficient" })).toBeNull();
    const v = metrics().volatility;
    expect(betaSentence({ ...v, beta: -0.2 })).toMatch(/against the market: .* about 0\.20% the other way\./);
    expect(betaSentence({ ...v, beta: 0.01 })).toMatch(/barely reacted/);
    expect(betaSentence({ ...v, beta: 0.5 })).toBe("It was less sensitive than average to market moves: when the S&P 500 "
      + "moved 1%, it tended to move about 0.50% the same way. The market explains 25% of its daily moves.");
    expect(betaSentence({ ...v, beta: 1.0 })).toMatch(/about as sensitive as average/);
    expect(betaSentence({ ...v, beta: 1.5 })).toMatch(/more sensitive than average/);
    expect(betaSentence({ ...v, beta: null })).toBeNull();
  });

  it("says how much the price swung apart from how closely it followed the market", () => {
    // The case that read wrong: a low beta, but more than twice the market's volatility.
    const v = { ...metrics().volatility, beta: 0.53, sigma: 0.402, sigma_market: 0.158 };
    expect(volatilitySentence(v)).toBe(
      "Over the last year this stock’s price swung more than the S&P 500: its volatility was 2.5× the index’s.");
    expect(betaSentence(v)).not.toMatch(/moved (less|more) than the market/);
    expect(volatilitySentence({ ...v, sigma: 0.11 })).toMatch(/less than the S&P 500: its volatility was 0\.7×/);
    expect(volatilitySentence({ ...v, sigma: 0.16 })).toMatch(/about as much as the S&P 500\./);
    expect(volatilitySentence({ ...v, sigma_market: null })).toBeNull();
  });
});

describe("spikes", () => {
  const daily: Point[] = [["2026-06-11", 1], ["2026-06-12", 1], ["2026-06-15", 1], ["2026-06-16", 1]];

  it("puts each spike on its chart point, or the week's last session", () => {
    expect(spikeTimes(["2026-06-15", "2026-06-12", "2026-01-02"], daily)).toEqual(["2026-06-12", "2026-06-15"]);
    const weekly: Point[] = [["2026-06-12", 1], ["2026-06-19", 1]];
    expect(spikeTimes(["2026-06-08", "2026-06-15", "2026-06-16", "2026-06-01"], weekly, "weekly"))
      .toEqual(["2026-06-12", "2026-06-19"]);
    expect(spikeTimes(["2026-07-01"], daily)).toEqual([]);
    expect(spikeTimes(["2026-06-15"], [])).toEqual([]);
  });

  it("joins filings on t and the session before (across the weekend), newest first", () => {
    const prev = new Map(daily.slice(1).map((p, i) => [p[0], daily[i][0]]));
    const events = [
      { id: "a", session: "2026-06-12" }, // Friday: the session before Monday 15 Jun
      { id: "b", session: "2026-06-15" },
      { id: "c", session: "2026-06-11" }, // two sessions before: not joined
    ];
    const rows = spikeRows([["2026-06-15", 4.1, 3e7, 1], ["2026-06-11", 3.2, 2e7, 1]], events, prev);
    expect(rows.map((r) => r.session)).toEqual(["2026-06-15", "2026-06-11"]);
    expect(rows[0].events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(rows[0].explained).toBe(true);
    expect(rows[1].events.map((e) => e.id)).toEqual(["c"]);
  });
});

describe("chart helpers", () => {
  it("picks nice ticks that cover the data", () => {
    expect(niceTicks(-0.023, 0.018, 4)).toEqual([-0.04, -0.02, 0, 0.02]); // range 0.041 / 4 -> step 0.02
    expect(niceTicks(80, 125, 4)).toEqual([80, 100, 120, 140]);
    expect(niceTicks(-0.271, 0, 3)).toEqual([-0.3, -0.2, -0.1, 0]);
    expect(niceTicks(5, 5)).toEqual([4.5, 4.75, 5, 5.25, 5.5]); // padded by 10%
    expect(niceTicks(NaN, 1)).toEqual([]);
  });

  it("maps linearly and finds the nearest point", () => {
    const y = linear(0, 10, 100, 0);
    expect(y(5)).toBe(50);
    expect(linear(3, 3, 0, 10)(3)).toBe(0);
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20], 16)).toBe(2);
    expect(nearestIndex([0, 10, 20], -5)).toBe(0);
    expect(nearestIndex([], 3)).toBe(-1);
  });
});
