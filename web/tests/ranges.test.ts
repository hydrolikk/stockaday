import { describe, expect, it } from "vitest";
import { type Point, RANGES, sliceRange } from "@/lib/ranges";

// Weekday sessions from 2020-01-01 to 2026-12-11, close = day index.
function sessions(from: string, to: string): Point[] {
  const out: Point[] = [];
  for (let t = Date.parse(from), i = 1; t <= Date.parse(to); t += 86_400_000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) out.push([new Date(t).toISOString().slice(0, 10), i++]);
  }
  return out;
}
const daily = sessions("2021-11-01", "2026-12-11");
const weekly: Point[] = [["1962-01-05", 1], ["2000-01-07", 2], ["2026-12-11", 3]];

describe("sliceRange", () => {
  it("cuts calendar months back from the last session", () => {
    expect(sliceRange(daily, weekly, "1M").from).toBe("2026-11-11");
    expect(sliceRange(daily, weekly, "3M").from).toBe("2026-09-11");
    expect(sliceRange(daily, weekly, "6M").from).toBe("2026-06-11");
    expect(sliceRange(daily, weekly, "1Y").from).toBe("2025-12-11");
    expect(sliceRange(daily, weekly, "5Y").from).toBe("2021-12-13"); // 11th is a Saturday
    for (const r of RANGES) expect(sliceRange(daily, weekly, r).to).toBe("2026-12-11");
  });

  it("YTD starts at the previous year's last session", () => {
    const s = sliceRange(daily, weekly, "YTD");
    expect(s.from).toBe("2025-12-31");
    expect(s.points[1][0]).toBe("2026-01-01");
  });

  it("YTD follows the year of the last session, not the calendar", () => {
    const d = sessions("2024-12-20", "2025-12-31");
    expect(sliceRange(d, [], "YTD").from).toBe("2024-12-31");
  });

  it("YTD for a stock listed this year starts at its first session", () => {
    const d = sessions("2026-03-02", "2026-12-11");
    expect(sliceRange(d, [], "YTD").from).toBe("2026-03-02");
  });

  it("clamps month ends (31 Mar minus one month is 28/29 Feb)", () => {
    const d: Point[] = [["2024-02-28", 1], ["2024-02-29", 2], ["2024-03-29", 3], ["2024-03-31", 4]];
    expect(sliceRange(d, [], "1M").from).toBe("2024-02-29");
  });

  it("Max uses the weekly series", () => {
    const s = sliceRange(daily, weekly, "MAX");
    expect(s.granularity).toBe("weekly");
    expect(s.points).toBe(weekly);
    expect(s.change).toBeCloseTo(2);
    expect(sliceRange(daily, weekly, "1Y").granularity).toBe("daily");
  });

  it("change is last over first minus one", () => {
    const s = sliceRange(daily, weekly, "1M");
    expect(s.change).toBeCloseTo(s.points.at(-1)![1] / s.points[0][1] - 1);
  });

  it("handles a stock with no prices", () => {
    for (const r of RANGES) {
      const s = sliceRange([], [], r);
      expect(s.points).toEqual([]);
      expect(s.change).toBeNull();
      expect(s.from).toBeNull();
    }
  });
});
