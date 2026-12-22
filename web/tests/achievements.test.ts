import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, ACHIEVEMENT_XP, type AchievementStats, evaluate, newAwards, progressText } from "@/lib/achievements";

const none: AchievementStats = {
  votes: 0, bothWays: false, bestDaily: 0, right: 0, bestRight: 0, right90: 0, contrarian: 0,
  upRight: 0, downRight: 0, sectorsRight: 0, bestSector: 0, scored: 0, accuracy: 0,
  bestFinish: null, xp: 0, named: false, hosts: false, boardMembers: 0,
  wrong: 0, bestWrong: 0, fortuneRight: 0, streams: 0,
};
const earned = (s: Partial<AchievementStats>) =>
  evaluate({ ...none, ...s }).filter((x) => x.earned).map((x) => x.achievement.code);
const state = (code: string, s: Partial<AchievementStats>) =>
  evaluate({ ...none, ...s }).find((x) => x.achievement.code === code)!;

describe("achievements", () => {
  it("have unique codes and names, and every difficulty", () => {
    for (const key of ["code", "name"] as const) {
      expect(new Set(ACHIEVEMENTS.map((a) => a[key])).size).toBe(ACHIEVEMENTS.length);
    }
    expect(new Set(ACHIEVEMENTS.map((a) => a.difficulty))).toEqual(new Set(["easy", "medium", "hard", "super"]));
    for (const a of ACHIEVEMENTS) expect(a.description).toMatch(/^[A-Z].*\.$/);
  });

  it("each have a badge picture, and no picture is left over", () => {
    const dir = path.join(__dirname, "..", "public", "achievements");
    const files = readdirSync(dir).filter((f) => !f.startsWith(".")).sort();
    expect(files).toEqual(ACHIEVEMENTS.map((a) => `${a.code}.webp`).sort());
  });

  it("starts with none earned", () => {
    expect(earned({})).toEqual([]);
  });

  it("counts votes, streaks and right calls at their thresholds", () => {
    expect(earned({ votes: 1 })).toEqual(["first-call"]);
    expect(earned({ votes: 10 })).toEqual(["first-call", "regular"]);
    expect(earned({ votes: 99 })).not.toContain("committed");
    expect(earned({ bestDaily: 7 })).toEqual(["warm-up", "week-strong"]);
    expect(earned({ bestRight: 15 })).toEqual(expect.arrayContaining(["hat-trick", "hot-hand", "unstoppable"]));
    expect(earned({ right: 1, right90: 1 })).toEqual(["on-the-board", "long-view"]);
  });

  it("keeps Unstoppable at 15 and Insider Trader at 20 right in a row", () => {
    expect(earned({ bestRight: 19 })).not.toContain("insider-trader");
    expect(earned({ bestRight: 20 })).toEqual(expect.arrayContaining(["unstoppable", "insider-trader"]));
    expect(state("insider-trader", { bestRight: 12 })).toMatchObject({ have: 12, need: 20 });
  });

  it("rewards wrong calls too: Rainy Day for the first, Cramer for 5 in a row", () => {
    expect(earned({ wrong: 1, bestWrong: 1 })).toEqual(["rainy-day"]);
    expect(earned({ wrong: 9, bestWrong: 4 })).toEqual(["rainy-day"]);
    expect(earned({ wrong: 5, bestWrong: 5 })).toEqual(["rainy-day", "cramer"]);
  });

  it("gives Fortune for a right call on a big US company and Streamer for a linked channel", () => {
    expect(earned({ fortuneRight: 1 })).toEqual(["fortune"]);
    expect(earned({ streams: 1 })).toEqual(["streamer"]);
    expect(earned({ streams: 2 })).toEqual(["streamer"]);
  });

  it("needs both directions for Both Sides", () => {
    expect(earned({ upRight: 12, downRight: 4 })).not.toContain("both-sides");
    expect(state("both-sides", { upRight: 12, downRight: 4 })).toMatchObject({ have: 9, need: 10 });
    expect(earned({ upRight: 5, downRight: 5 })).toContain("both-sides");
  });

  it("needs enough scored calls and the accuracy for Sharp and Oracle", () => {
    expect(state("sharp", { scored: 30, accuracy: 0.9 })).toMatchObject({ earned: false, have: 30, need: 50 });
    expect(state("sharp", { scored: 60, accuracy: 0.55 })).toMatchObject({ earned: false, have: 49, need: 50 });
    expect(state("sharp", { scored: 60, accuracy: 0.6 }).earned).toBe(true);
    expect(state("oracle", { scored: 100, accuracy: 0.7 }).earned).toBe(true);
  });

  it("rewards season finishes and levels", () => {
    expect(earned({ bestFinish: 3 })).toEqual(["podium"]);
    expect(earned({ bestFinish: 1 })).toEqual(["podium", "champion"]);
    expect(earned({ xp: 250 })).toEqual(["promoted"]);
    expect(earned({ xp: 50000 })).toEqual(["promoted", "analyst", "manager", "legend"]);
  });

  it("describes the progress of a locked achievement", () => {
    expect(progressText(state("committed", { votes: 42 }))).toBe("42 of 100 votes");
    expect(progressText(state("first-call", {}))).toBe("0 of 1 vote");
    expect(progressText(state("named", {}))).toBe("");
    expect(progressText(state("analyst", { xp: 400 }))).toBe("400 of 1,500 XP");
    expect(state("regular", { votes: 40 }).have).toBe(10); // capped at the goal
  });

  it("are worth XP by difficulty, awarded once", () => {
    expect(ACHIEVEMENT_XP).toEqual({ easy: 25, medium: 75, hard: 200, super: 500 });
    const all = ACHIEVEMENTS.reduce((t, a) => t + ACHIEVEMENT_XP[a.difficulty], 0);
    expect(all).toBe(6000);
    const states = evaluate({ ...none, votes: 10, bestRight: 3 });
    expect(newAwards(states, new Set())).toEqual([
      { code: "first-call", xp: 25 }, { code: "regular", xp: 25 }, { code: "hat-trick", xp: 75 },
    ]);
    expect(newAwards(states, new Set(["first-call", "regular"]))).toEqual([{ code: "hat-trick", xp: 75 }]);
    expect(newAwards(evaluate(none), new Set())).toEqual([]);
  });
});
