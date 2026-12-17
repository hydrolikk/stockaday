// Chart time ranges (SPEC §5.3). Pure functions, unit-tested.

/** ISO session date, close, shares traded, then open, high and low (for the candlestick view). */
export type Point = [
  date: string, close: number, volume?: number, open?: number, high?: number, low?: number,
];

export const RANGES = ["1M", "3M", "6M", "YTD", "1Y", "5Y", "MAX"] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = "1Y";

export const RANGE_LABELS: Record<Range, string> = {
  "1M": "1M", "3M": "3M", "6M": "6M", YTD: "YTD", "1Y": "1Y", "5Y": "5Y", MAX: "Max",
};

const MONTHS: Partial<Record<Range, number>> = { "1M": 1, "3M": 3, "6M": 6, "1Y": 12, "5Y": 60 };

function minusMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) - months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

export interface RangeSlice {
  points: Point[];
  granularity: "daily" | "weekly";
  change: number | null; // last / first - 1
  from: string | null;
  to: string | null;
}

/**
 * Daily ranges cut the daily series; YTD starts at the last session of the previous year
 * (the base of the year-to-date return); Max uses the weekly series.
 */
export function sliceRange(daily: Point[], weekly: Point[], range: Range): RangeSlice {
  let points: Point[];
  if (range === "MAX") {
    points = weekly;
  } else if (daily.length === 0) {
    points = [];
  } else {
    const last = daily[daily.length - 1][0];
    if (range === "YTD") {
      const yearStart = `${last.slice(0, 4)}-01-01`;
      const firstThisYear = daily.findIndex(([d]) => d >= yearStart);
      points = firstThisYear === -1 ? [] : daily.slice(Math.max(0, firstThisYear - 1));
    } else {
      const start = minusMonths(last, MONTHS[range]!);
      points = daily.filter(([d]) => d >= start);
    }
  }
  const first = points[0];
  const lastPoint = points[points.length - 1];
  return {
    points,
    granularity: range === "MAX" ? "weekly" : "daily",
    change: points.length >= 2 ? lastPoint[1] / first[1] - 1 : null,
    from: first?.[0] ?? null,
    to: lastPoint?.[0] ?? null,
  };
}
