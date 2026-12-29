import { describe, expect, it } from "vitest";
import { calmarSentence, exposureWords, famaFrenchSentence, likelyRange, ratio, sortinoSentence } from "@/lib/advanced";
import type { Calmar, FamaFrench, Sortino } from "@/lib/scores";

const reward = (sortino: number) => ({ ret: 0.1, downside: 0.1, sortino, sharpe: 0.4 });
const sortino = (stock: number, market: number | null): Sortino => ({
  status: "ok", obs: 756, risk_free: 0.043, stock: reward(stock), market: market == null ? null : reward(market),
});

describe("advanced analytics words", () => {
  it("ratios use a real minus sign", () => {
    expect(ratio(1.402)).toBe("1.40");
    expect(ratio(-0.4)).toBe("−0.40");
    expect(ratio(undefined)).toBe("—");
  });

  it("the Sortino ratio against the index's", () => {
    expect(sortinoSentence(sortino(1.4, 0.9))).toBe(
      "For each 1% of downside swings, the stock earned 1.40% above cash; the S&P 500, 0.90%. Its "
      + "holders were better paid for the falls they sat through than the index's.",
    );
    expect(sortinoSentence(sortino(0.3, 0.9))).toContain("were less well paid for the falls they sat through than");
    expect(sortinoSentence(sortino(0.85, 0.9))).toContain("were about as well paid for the falls they sat through as");
    expect(sortinoSentence(sortino(-0.3, 0.9))).toBe(
      "The stock earned less than cash would have, so the ratio is below 0: holders were not paid for its falls.",
    );
    expect(sortinoSentence(sortino(1.4, null))).toBe("For each 1% of downside swings, the stock earned 1.40% above cash.");
    expect(sortinoSentence({ status: "insufficient" })).toBeNull();
  });

  it("the Calmar ratio tells the worst drop", () => {
    const drop = { cagr: 0.12, drop: -0.2, peak: "2025-02-05", low: "2025-07-09", back: "2025-11-12" as string | null, calmar: 0.6 };
    const c: Calmar = { status: "ok", obs: 756, stock: drop, market: { ...drop, calmar: 0.75 } };
    expect(calmarSentence(c)).toBe(
      "The stock gained 12.0% a year, and its worst drop was 20.0%, from 5 Feb 2025 to 9 Jul 2025. "
      + "It was back at its old high on 12 Nov 2025. That is 0.60% of yearly gain for each 1% of the "
      + "drop, against 0.75% for the S&P 500.",
    );
    const lost = calmarSentence({ ...c, stock: { ...drop, cagr: -0.08, back: null, calmar: -0.4 } });
    expect(lost).toContain("The stock lost 8.0% a year");
    expect(lost).toContain("It has not been back at that high since.");
    expect(lost).toContain("no gain to set against the drop");
    expect(calmarSentence({ ...c, market: null })).toMatch(/each 1% of the drop\.$/);
  });

  it("an exposure is only named when 0 is out of its likely range", () => {
    expect(likelyRange([0.5, 0.1]).map((v) => v.toFixed(3))).toEqual(["0.304", "0.696"]);
    expect(exposureWords("value", [0.15, 0.1])).toBe("No clear link");
    expect(exposureWords("value", [0.05, 0.01])).toBe("No clear link"); // sure, but tiny
    expect(exposureWords("value", [0.6, 0.1])).toBe("Like cheap stocks");
    expect(exposureWords("value", [-0.9, 0.2])).toBe("Like expensive (growth) stocks");
    expect(exposureWords("size", [-0.5, 0.1])).toBe("Like large companies");
    expect(exposureWords("size", [0.5, 0.1])).toBe("Like small companies");
    expect(exposureWords("profitability", [-0.8, 0.2])).toBe("Like companies with thin or no profits");
    expect(exposureWords("investment", [-0.8, 0.2])).toBe("Like companies that expand fast");
  });

  it("the market's exposure is read against 1", () => {
    expect(exposureWords("market", [1.5, 0.1])).toBe("Reacts more than most");
    expect(exposureWords("market", [1.05, 0.05])).toBe("Reacts like most");
    expect(exposureWords("market", [0.5, 0.1])).toBe("Reacts less than most");
    expect(exposureWords("market", [0.1, 0.1])).toBe("No clear link");
    expect(exposureWords("market", [-0.6, 0.1])).toBe("Tends to go the other way");
  });

  it("alpha comes with its doubt", () => {
    const f: FamaFrench = {
      status: "ok", obs: 756, start: "2023-10-23", end: "2026-10-30", r2: 0.4, alpha: [0.2, 0.15],
      exposures: { market: [1, 0.1], size: [0, 0.1], value: [0, 0.1], profitability: [0, 0.1], investment: [0, 0.1] },
    };
    expect(famaFrenchSentence(f)).toBe(
      "The stock has not moved like any one kind of company. Together, the five factors explain 40% of "
      + "its daily moves; the rest was its own: company news, its industry, chance. The return they leave unexplained, called alpha, was +20.0% a year, "
      + "likely between −9.4% and +49.4%: too wide a range to tell it from luck.",
    );
    expect(famaFrenchSentence({ ...f, alpha: [0.2, 0.09] })).toContain(
      "more than luck usually explains, though about 1 stock in 20 looks this way by chance.",
    );
    expect(famaFrenchSentence({ ...f, alpha: [-0.4, 0.1] })).toContain("worse than luck usually explains");
    expect(famaFrenchSentence({ status: "missing" })).toBeNull();
    // The kind of company comes first, from the clear links alone.
    const growth = { ...f.exposures, size: [-0.5, 0.1], value: [-0.9, 0.2] } as typeof f.exposures;
    expect(famaFrenchSentence({ ...f, exposures: growth })).toMatch(/^The stock has moved like large and highly priced companies\. /);
    const steady = { ...f.exposures, size: [-0.5, 0.1], profitability: [0.4, 0.1], investment: [0.3, 0.1] } as typeof f.exposures;
    expect(famaFrenchSentence({ ...f, exposures: steady })).toMatch(/^The stock has moved like large, very profitable and slowly expanding companies\. /);
  });
});
