import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_LEVEL, SUB_LEVELS, TITLES, TOP, XP, levelFor, levelStart } from "@/lib/xp";

// The same file the jobs read: both sides must award and show the same values.
const shared = JSON.parse(readFileSync(path.resolve(__dirname, "../../shared/xp.json"), "utf8"));

describe("xp values", () => {
  it("match shared/xp.json", () => {
    expect(XP.vote).toBe(shared.vote);
    expect(XP.right).toEqual({ 7: shared.right["7"], 90: shared.right["90"] });
    expect(XP.contrarian).toEqual({ 7: shared.contrarian["7"], 90: shared.contrarian["90"] });
    expect(XP.dailyStreak).toEqual(shared.daily_streak);
    expect(XP.rightStreak).toEqual(shared.right_streak);
    expect(Object.fromEntries(Object.entries(XP.milestones).map(([k, v]) => [k, v]))).toEqual(shared.milestones);
    expect(TITLES).toEqual(shared.titles);
    expect(TOP).toBe(shared.top);
    expect(SUB_LEVELS).toBe(shared.sub_levels);
  });

  it("vote XP matches the player_xp view in the migrations", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../db/migrations/0017_xp.sql"), "utf8");
    expect(sql).toContain(`coalesce(v.n, 0) * ${XP.vote}`);
    const ledger = readFileSync(path.resolve(__dirname, "../../db/migrations/0018_xp_ledger.sql"), "utf8");
    expect(ledger).toContain(`${XP.vote} AS xp`);
  });
});

describe("levels", () => {
  it("start each title at its XP", () => {
    TITLES.forEach(([, xp], i) => expect(levelStart(i * SUB_LEVELS + 1)).toBe(xp));
  });

  it("split each title evenly", () => {
    expect([1, 2, 3, 4, 5, 6].map(levelStart)).toEqual([0, 50, 100, 150, 200, 250]);
    expect(levelStart(MAX_LEVEL)).toBe(90000);
  });

  it("names the level for some XP", () => {
    expect(levelFor(0)).toMatchObject({ level: 1, name: "Market Rookie I", floor: 0, next: 50, progress: 0 });
    expect(levelFor(49).level).toBe(1);
    expect(levelFor(50).name).toBe("Market Rookie II");
    const l = levelFor(1800); // Equity Analyst: 1500 + 300 per level
    expect(l).toMatchObject({ level: 17, name: "Equity Analyst II", floor: 1800, next: 2100, progress: 0 });
    expect(levelFor(1950).progress).toBeCloseTo(0.5);
    expect(levelFor(50000).name).toBe("Market Legend I");
    expect(levelFor(1e9)).toMatchObject({ level: MAX_LEVEL, name: "Market Legend V", next: null, progress: 1 });
    expect(levelFor(-5).level).toBe(1);
  });
});
