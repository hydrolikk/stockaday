import { describe, expect, it } from "vitest";
import type { CorrelationMetrics } from "@/lib/analytics";
import { formatRho, leastNote, peerIds } from "@/lib/correlation";

describe("correlation helpers", () => {
  it("formats with a true minus sign", () => {
    expect([formatRho(0.8234), formatRho(-0.153), formatRho(-0.001), formatRho(1)])
      .toEqual(["0.82", "−0.15", "0.00", "1.00"]);
  });

  it("collects each peer id once", () => {
    const m: CorrelationMetrics = {
      status: "ok",
      raw: { most: [[2, "B", 0.9, 252], [3, "C", 0.8, 252]], least: [[4, "D", -0.2, 252]] },
      adjusted: { most: [[3, "C", 0.5, 252]], least: [[5, "E", -0.3, 250]] },
    };
    expect(peerIds(m)).toEqual([2, 3, 4, 5]);
    expect(peerIds({ status: "insufficient" })).toEqual([]);
    expect(peerIds(undefined)).toEqual([]);
  });

  it("says when nothing moved against the stock", () => {
    expect(leastNote([[2, "B", 0.05, 252], [3, "C", 0.1, 252]], "KO"))
      .toBe("No stock moved against KO: these are the least related.");
    expect(leastNote([[2, "B", -0.05, 252]], "KO")).toBeNull();
    expect(leastNote([], "KO")).toBeNull();
  });
});
