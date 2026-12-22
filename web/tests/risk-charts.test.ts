import { describe, expect, it } from "vitest";
import { freeSpot, placeLabels } from "@/lib/labels";
import { type PeHistory, peLine } from "@/lib/scores";

describe("the P/E line", () => {
  const daily: [string, number, number][] = [
    ["2026-01-29", 90, 1], ["2026-01-30", 100, 1], ["2026-02-02", 102, 1], ["2026-02-03", 104, 1],
    ["2026-02-27", 110, 1], ["2026-03-02", 112, 1], ["2026-03-03", 120, 1],
  ];
  const p: PeHistory = {
    status: "ok", now: 28,
    points: [["2026-01-30", 25], ["2026-02-27", 27.5]],
    eps: [["2026-01-30", 4], ["2026-02-02", -1], ["2026-02-03", 4]],
  };
  it("divides every close by the earnings known that day, up to the day of the scores", () => {
    expect(peLine(p, daily, "2026-03-02")).toEqual([
      ["2026-01-30", 25], ["2026-02-02", null], ["2026-02-03", 26], ["2026-02-27", 27.5], ["2026-03-02", 28],
    ]);
  });
  it("falls back to the month ends without the earnings dates", () => {
    const months = [["2026-01-30", 25], ["2026-02-27", 27.5], ["2026-03-02", 28]];
    expect(peLine({ ...p, eps: undefined }, daily, "2026-03-02")).toEqual(months);
    // After a 2-for-1 split the closes halve, but the stored earnings do not.
    const split = daily.map(([d, c, v]) => [d, c / 2, v] as [string, number, number]);
    expect(peLine(p, split, "2026-03-02")).toEqual(months);
    // A last month end that is the day of the scores is not repeated.
    expect(peLine({ ...p, eps: undefined }, daily, "2026-02-27")).toHaveLength(2);
  });
  it("is empty when there never was a P/E", () => {
    expect(peLine({ status: "negative_eps", points: [["2026-01-30", null]] }, daily, "2026-03-02")).toEqual([]);
    expect(peLine({ status: "foreign" }, daily, "2026-03-02")).toEqual([]);
  });
});

describe("names inside a chart", () => {
  const area = { right: 300, top: 0, bottom: 200 };
  it("puts a point's name to its right when nothing is there", () => {
    expect(placeLabels([{ x: 100, y: 100, text: "KO" }], area)[0]).toMatchObject({ x: 110, anchor: "start" });
  });
  it("moves a name off its neighbours, their names and the edge", () => {
    const [edge] = placeLabels([{ x: 290, y: 100, text: "META" }], area);
    expect(edge.anchor).toBe("end");
    const [left, right] = placeLabels([
      { x: 100, y: 100, text: "Mix" }, { x: 120, y: 100, text: "BRK.B" },
    ], area);
    expect(left.anchor).toBe("end");
    expect(right.anchor).toBe("start");
    const [, , middle] = placeLabels([
      { x: 100, y: 100, text: "A" }, { x: 140, y: 100, text: "B" }, { x: 120, y: 100, text: "KOF" },
    ], area);
    expect(middle.anchor).toBe("middle");
  });
  it("writes a level's name where the line leaves room", () => {
    const flat = (y: number) => Array.from({ length: 31 }, (_, i) => [i * 10, y] as [number, number]);
    expect(freeSpot(flat(150), 50, 40, 300)).toEqual({ x: 6, above: true });
    expect(freeSpot(flat(40), 50, 40, 300)).toEqual({ x: 6, above: false });
    // A line that zigzags through the level on the left and leaves it on the right.
    const wild = flat(150).map(([x], i) => [x, x >= 150 ? 150 : i % 2 ? 40 : 61] as [number, number]);
    expect(freeSpot(wild, 50, 40, 300)).toEqual({ x: 150, above: true });
    expect(freeSpot([], 50, 40, 300)).toEqual({ x: 6, above: true });
  });
});
