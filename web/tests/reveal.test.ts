import { describe, expect, test } from "vitest";
import {
  type RevealCall, change, drawLine, levelChange, movePath, placesUp, tally, tallyText, tallyXp, verdict,
} from "@/lib/revealRules";

// The results reveal's rules (SPEC §5.11).

const call = (direction: "up" | "down", outcome: RevealCall["outcome"], xp = 0) => ({ direction, outcome, xp });

describe("what a scored call says", () => {
  test("right when the stock went the way called; flat and void count for nobody", () => {
    expect(verdict(call("up", "up"))).toBe("right");
    expect(verdict(call("down", "down"))).toBe("right");
    expect(verdict(call("up", "down"))).toBe("wrong");
    expect(verdict(call("down", "flat"))).toBe("flat");
    expect(verdict(call("up", "void"))).toBe("void");
  });

  test("the tally leaves out the zeros, and flat and void are not counted", () => {
    const t = tally([call("up", "up"), call("up", "down"), call("down", "down"), call("up", "flat"), call("up", "void")]);
    expect(t).toEqual({ right: 2, wrong: 1, uncounted: 2 });
    expect(tallyText(t)).toBe("2 right, 1 wrong, 2 not counted");
    expect(tallyText({ right: 0, wrong: 3, uncounted: 0 })).toBe("3 wrong");
    expect(tallyXp([call("up", "up", 37), call("up", "down")])).toBe(37);
  });

  test("the change is between the two closes it was scored on", () => {
    expect(change({ startClose: 50, endClose: 51 })).toBeCloseTo(0.02);
    expect(change({ startClose: 50, endClose: null })).toBeNull();
    expect(change({ startClose: null, endClose: null })).toBeNull();
  });
});

describe("the line", () => {
  const closes = [
    { date: "2026-12-01", close: 100 }, { date: "2026-12-02", close: 104 }, { date: "2026-12-03", close: 98 },
    { date: "2026-12-04", close: 102 },
  ];

  test("runs from the first close to the deciding one", () => {
    const path = movePath(100, 102, closes, "2026-12-01", "2026-12-04");
    expect(path.map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.04, -0.02, 0.02]);
  });

  test("a split after the scoring (every stored close halved) changes nothing", () => {
    const halved = closes.map((c) => ({ ...c, close: c.close / 2 }));
    expect(movePath(100, 102, halved, "2026-12-01", "2026-12-04"))
      .toEqual(movePath(100, 102, closes, "2026-12-01", "2026-12-04"));
  });

  test("with the ends alone it is straight; with no scored closes there is none", () => {
    expect(movePath(100, 90, [], "2026-12-01", "2026-12-04")).toEqual([0, 90 / 100 - 1]);
    expect(movePath(100, null, [], "2026-12-01", null)).toEqual([]);
    expect(drawLine([])).toBeNull();
  });

  test("fills its box, higher closes nearer the top", () => {
    const line = drawLine([0, 0.04, -0.02, 0.02])!;
    expect(line.d.startsWith("M0 ")).toBe(true);
    expect(line.d).toContain("33.33 12");   // the highest close
    expect(line.d).toContain("66.67 88");   // the lowest
    expect(line.end).toBeLessThan(line.zero); // it ended above where it started
    expect(drawLine([0, 0])).toEqual({ d: "M0 50L100 50", zero: 50, end: 50 });
  });
});

describe("what the calls changed", () => {
  test("the level before and after their XP", () => {
    // Market Rookie: a level every 50 XP.
    expect(levelChange(140, 25)).toMatchObject({ up: false, before: { level: 3 }, after: { level: 3 } });
    expect(levelChange(160, 25)).toMatchObject({ up: true, before: { level: 3 }, after: { level: 4 } });
  });

  test("places gained: never negative, and only from a known place", () => {
    const rank = { rank: 4, players: 20, since: "2026-12-14" };
    expect(placesUp({ ...rank, before: 7 })).toBe(3);
    expect(placesUp({ ...rank, before: 2 })).toBe(0);
    expect(placesUp({ ...rank, before: null })).toBe(0);
    expect(placesUp(null)).toBe(0);
  });
});
