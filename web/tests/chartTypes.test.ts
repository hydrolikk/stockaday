import { describe, expect, it } from "vitest";
import { candles, dotAnchors, isChartType } from "@/lib/chartTypes";
import type { Point } from "@/lib/ranges";

const points: Point[] = [
  ["2026-12-10", 95.18, 1e7, 94.5, 95.6, 94.2],
  ["2026-12-11", 94.18, 1.5e7], // no open, high or low: a flat candle at the close
];

describe("chart types", () => {
  it("builds candles from open, high, low and close", () => {
    expect(candles(points)).toEqual([
      { time: "2026-12-10", open: 94.5, high: 95.6, low: 94.2, close: 95.18 },
      { time: "2026-12-11", open: 94.18, high: 94.18, low: 94.18, close: 94.18 },
    ]);
  });

  it("keeps a candle's wick around its body", () => {
    const [c] = candles([["2026-12-10", 10, 0, 12, 11, 9.5]]); // high below the open
    expect(c.high).toBe(12);
    expect(c.low).toBe(9.5);
  });

  it("puts event dots on the close, or on the wick top for candles", () => {
    expect(dotAnchors("line", points)).toBe(points);
    expect(dotAnchors("gainloss", points)).toBe(points);
    expect(dotAnchors("candles", points)).toEqual([["2026-12-10", 95.6], ["2026-12-11", 94.18]]);
  });

  it("accepts only known views from storage", () => {
    expect(isChartType("candles")).toBe(true);
    expect(isChartType("bars")).toBe(false);
    expect(isChartType(null)).toBe(false);
  });
});
