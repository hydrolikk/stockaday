import { describe, expect, it } from "vitest";
import {
  formatCompact, formatDate, formatEventTime, formatPercent, formatPrice, formatShares,
} from "@/lib/format";

describe("format", () => {
  it("prices", () => {
    expect(formatPrice(94.18)).toBe("$94.18");
    expect(formatPrice(1234.5)).toBe("$1,234.50");
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(Number.NaN)).toBe("—");
  });
  it("compact numbers", () => {
    expect(formatCompact(312_400_000_000)).toBe("312.4B");
    expect(formatCompact(2_100_000_000_000)).toBe("2.1T");
    expect(formatCompact(15_074_500)).toBe("15.1M");
    expect(formatCompact(9_500)).toBe("9,500");
    expect(formatCompact(undefined)).toBe("—");
  });
  it("percentages use a true minus sign", () => {
    expect(formatPercent(0.0321)).toBe("+3.21%");
    expect(formatPercent(-0.005)).toBe("−0.50%");
    expect(formatPercent(0)).toBe("0.00%");
    expect(formatPercent(-0.00001)).toBe("0.00%");
  });
  it("dates without time-zone shifts", () => {
    expect(formatDate("2026-12-11")).toBe("11 Dec 2026");
    expect(formatDate("2026-01-01")).toBe("1 Jan 2026");
  });
  it("event times in New York, across daylight saving", () => {
    expect(formatEventTime("2026-10-27T10:58:13Z")).toBe("27 Oct 2026, 6:58 AM ET");
    expect(formatEventTime("2026-02-10T11:59:38Z")).toBe("10 Feb 2026, 6:59 AM ET");
    expect(formatEventTime("2026-11-24T02:35:00Z")).toBe("23 Nov 2026, 9:35 PM ET");
  });
  it("share counts", () => {
    expect(formatShares(4_301_902_335)).toBe("4.30B");
    expect(formatShares(25_400_000)).toBe("25.40M");
    expect(formatShares(null)).toBe("—");
  });
});
