import { describe, expect, it } from "vitest";
import { formatCompact, formatDate, formatPercent, formatPrice } from "@/lib/format";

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
});
