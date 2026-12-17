// Price chart views (SPEC §5.3). Pure functions, unit-tested.
import type { Point } from "@/lib/ranges";

export const CHART_TYPES = ["line", "gainloss", "candles"] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export const DEFAULT_CHART_TYPE: ChartType = "line";

export const CHART_TYPE_LABELS: Record<ChartType, string> = {
  line: "Line", gainloss: "Gain/loss", candles: "Candles",
};

export const CHART_TYPE_HELP: Record<ChartType, string> = {
  line: "Closing price",
  gainloss: "Green above the first close of the range, red below it",
  candles: "Open, high, low and close of each session (each week on Max)",
};

export function isChartType(v: unknown): v is ChartType {
  return typeof v === "string" && (CHART_TYPES as readonly string[]).includes(v);
}

export interface Candle { time: string; open: number; high: number; low: number; close: number }

/** A candle per point. A missing open, high or low falls back to the close (a flat candle). */
export function candles(points: readonly Point[]): Candle[] {
  return points.map(([time, close, , open, high, low]) => {
    const o = open ?? close;
    return {
      time, open: o, close,
      high: Math.max(high ?? close, o, close),
      low: Math.min(low ?? close, o, close),
    };
  });
}

/**
 * Where the event dots sit: on the close for the line views, on the top of the wick for
 * candles, so a dot never covers a candle.
 */
export function dotAnchors(type: ChartType, points: readonly Point[]): Point[] {
  if (type !== "candles") return points as Point[];
  return candles(points).map((c) => [c.time, c.high]);
}
