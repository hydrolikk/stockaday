import { describe, expect, it } from "vitest";
import type { DotPosition } from "@/components/chart/eventDots";
import { DOT_SPACING, R_COUNT, R_SINGLE, mergeDots } from "@/components/chart/mergeDots";

function dot(kind: "news" | "filing", x: number, count = 1, time = `t${x}`): DotPosition {
  return { id: `${kind}:${time}`, kind, times: [time], x, y: 100, r: count > 1 ? R_COUNT : R_SINGLE, count };
}

describe("mergeDots", () => {
  it("keeps dots that do not overlap apart", () => {
    const out = mergeDots([dot("news", 10), dot("news", 10 + DOT_SPACING), dot("filing", 12)]);
    expect(out.map((d) => [d.kind, d.x, d.count])).toEqual([
      ["news", 10, 1], ["news", 10 + DOT_SPACING, 1], ["filing", 12, 1],
    ]);
  });

  it("merges overlapping dots of one color, summing the counts", () => {
    const out = mergeDots([dot("filing", 100), dot("filing", 107, 2), dot("news", 103)]);
    const filing = out.filter((d) => d.kind === "filing");
    expect(filing).toHaveLength(1);
    expect(filing[0]).toMatchObject({ x: 103.5, count: 3, r: R_COUNT, times: ["t100", "t107"] });
    expect(out.filter((d) => d.kind === "news")).toHaveLength(1); // colors never merge
  });

  it("does not chain: news on every session of a year stays many small groups", () => {
    // 1Y on a ~950 px chart: about 250 sessions, 3.8 px apart, each with 5 headlines.
    const raw = Array.from({ length: 250 }, (_, i) => dot("news", 20 + i * 3.8, 5));
    const out = mergeDots(raw);
    expect(out.length).toBeGreaterThan(25);
    expect(out.reduce((s, d) => s + d.count, 0)).toBe(250 * 5); // nothing lost
    expect(out.flatMap((d) => d.times)).toEqual(raw.map((d) => d.times[0])); // each once, in order
    for (const [a, b] of out.slice(0, -1).map((d, i) => [d, out[i + 1]])) {
      expect(b.x - a.x).toBeGreaterThanOrEqual(DOT_SPACING); // merged dots never overlap
    }
    for (const d of out) expect(d.times.length).toBeLessThanOrEqual(10); // a few sessions each
  });
});
