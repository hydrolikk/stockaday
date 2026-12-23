import { describe, expect, it } from "vitest";
import {
  type BreadthRow, breadthSentence, cellTitle, heat, sectorTable, wellCovered,
} from "@/lib/market";
import { phaseSentence, rangeSentence, sessionsWords, versus } from "@/lib/trend";
import { type PeHistory, peSentence, peUnavailable } from "@/lib/scores";

function row(date: string, above200: number, over: Partial<BreadthRow> = {}): BreadthRow {
  return {
    date, stocks: 1000, n50: 1000, above50: 600, n200: 900, above200, nHl: 900,
    newHighs: 42, newLows: 17, advancers: 1234, decliners: 987, unchanged: 10, ...over,
  };
}

describe("market breadth", () => {
  it("sums up the last session against a month before", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`2026-11-${String(i + 1).padStart(2, "0")}`, 450));
    rows[rows.length - 1] = row("2026-12-18", 522);
    expect(breadthSentence(rows)).toBe(
      "On 18 Dec 2026, 58% of the stocks we follow closed above their 200-day average (50% a "
      + "month earlier) and 60% above their 50-day average. 42 closed at a 52-week high and 17 "
      + "at a 52-week low; 1,234 rose and 987 fell.",
    );
    expect(breadthSentence([])).toBeNull();
  });

  it("skips a session for which most stocks have no price", () => {
    const rows = [row("2026-12-18", 500), row("2026-12-21", 510, { stocks: 700 }), row("2026-12-22", 4, { stocks: 30 })];
    expect(wellCovered(rows).map((r) => r.date)).toEqual(["2026-12-18", "2026-12-21"]);
    expect(wellCovered([])).toEqual([]);
  });
});

describe("sector table", () => {
  it("computes returns, sorts by 3 months and shades against the S&P 500", () => {
    const t = sectorTable(
      "2026-12-18",
      { name: "S&P 500", now: 110, past: { m1: 100, m3: 100, m6: 100, y1: 100, ytd: 100 } },
      [
        { name: "Energy", now: 95, past: { m1: 100, m3: 100, m6: null }, stocks: 40 },
        { name: "Utilities", now: 120, past: { m1: 100, m3: 100, ytd: 0 }, stocks: 30 },
        { name: "Industrials", now: 100, past: { m1: 100, m3: 100 }, stocks: 0 }, // all delisted
      ],
    );
    expect(t.sectors.map((s) => s.name)).toEqual(["Utilities", "Energy"]);
    expect(t.sectors[0].returns.m3).toBeCloseTo(0.2);
    expect(t.sectors[0].returns.ytd).toBeNull(); // a zero base is no base
    expect(t.sectors[1].returns.m6).toBeNull();
    expect(t.sp500.m1).toBeCloseTo(0.1);
    expect(heat(0.2, 0.1)).toBe(3);
    expect(heat(0.12, 0.1)).toBe(1);
    expect(heat(0.105, 0.1)).toBe(0);
    expect(heat(-0.05, 0.1)).toBe(-3);
    expect(heat(null, 0.1)).toBe(0);
    expect(cellTitle(0.125, 0.1)).toBe("+12.5%, 2.5 points ahead of the S&P 500 (+10.0%)");
    expect(cellTitle(0.05, 0.1)).toBe("+5.0%, 5.0 points behind the S&P 500 (+10.0%)");
  });
});

describe("where the price sits", () => {
  it("names the phase and how long it has lasted", () => {
    expect(sessionsWords(12)).toBe("12 sessions");
    expect(sessionsWords(95)).toBe("about 5 months");
    expect(phaseSentence("KO", {
      status: "ok", obs: 900, phase: "up", phase_sessions: 95, phase_since: "2026-08-03",
      close: 70, ma200: 60, ma200_change: 0.01,
    })).toBe("KO is in an uptrend for about 5 months, since 3 Aug 2026: the price is above its "
      + "150-day average, which is above a rising 200-day average.");
    expect(phaseSentence("KO", {
      status: "ok", obs: 300, phase: "sideways", phase_sessions: 80, phase_since: null,
      close: 55, ma200: 60, ma200_change: -0.002,
    })).toBe("KO has no clear trend for at least 4 months: the price is below a falling "
      + "200-day average, but the price and its averages do not line up.");
  });

  it("places the price in its range and ranks the 12-month return", () => {
    expect(rangeSentence({
      status: "ok", obs: 900, below_high: -0.082, above_low: 0.31, return_12m: 0.142,
      sp500_12m: 0.091, rs_percentile: 72.4, rs_peers: 2400,
    })).toBe("It is 8.2% below its 52-week high and 31.0% above its low. Over 12 months it "
      + "returned +14.2% (S&P 500 +9.1%), more than 72% of the other 2,400 stocks we follow.");
    expect(rangeSentence({ status: "ok", obs: 900, below_high: 0, above_low: 0.2, return_12m: null }))
      .toBe("It closed at its 52-week high and 20.0% above its low.");
    expect(versus(103.1, 100)).toBe("+3.1%");
    expect(versus(undefined, 100)).toBe("—");
  });
});

describe("P/E against its history", () => {
  const base: PeHistory = {
    status: "ok", now: 24.1, percentile: 78, start: "2022-01-31", low: 15.2, high: 31,
    median: 21.4, p10: 17, p90: 28.5, sector: "Consumer Staples", sector_median: 18,
  };
  it("compares today with the months before", () => {
    expect(peSentence(base)).toBe(
      "At 24.1 times the last 12 months' earnings, the P/E is higher than in 78% of the months "
      + "since Jan 2022. Over that time it ranged from 15.2 to 31.0, with a median of 21.4; 8 "
      + "months in 10 were between 17.0 and 28.5. The median P/E in Consumer Staples today is 18.0.",
    );
    expect(peSentence({ ...base, percentile: 10, sector: undefined, sector_median: undefined }))
      .toMatch(/the P\/E is lower than in 90% of the months since Jan 2022\./);
  });
  it("explains a loss, and what is missing", () => {
    expect(peSentence({ status: "negative_eps", median: 21.4, start: "2022-01-31" })).toBe(
      "The last four reported quarters add up to a loss, so there is no P/E today. Since Jan "
      + "2022, its median P/E was 21.4.",
    );
    expect(peSentence({ status: "foreign" })).toBeNull();
    expect(peUnavailable({ status: "multi_class" })).toMatch(/several share classes/);
    expect(peUnavailable(undefined)).toMatch(/no quarterly earnings/);
  });
});
