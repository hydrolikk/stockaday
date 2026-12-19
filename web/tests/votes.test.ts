import { describe, expect, it } from "vitest";
import { checkNickname, displayName } from "@/lib/nickname";
import { isSession, nyseHolidays, voteWindow } from "@/lib/voteDates";

describe("leaderboard names", () => {
  it("shows the nickname, else the player number", () => {
    expect(displayName("Bull Run", 7)).toBe("Bull Run");
    expect(displayName(null, "4821")).toBe("Player 4821");
  });

  it("cleans and accepts good names", () => {
    expect(checkNickname("  Bull   Run ")).toEqual({ ok: true, value: "Bull Run" });
    expect(checkNickname("x_y-z9")).toEqual({ ok: true, value: "x_y-z9" });
    expect(checkNickname("a".repeat(20)).ok).toBe(true);
  });

  it("refuses bad names", () => {
    for (const bad of ["ab", "a".repeat(21), "-abc", "abc_", "héllo", "a<b>c", "tab\tbed!"]) {
      expect(checkNickname(bad).ok, bad).toBe(false);
    }
    for (const reserved of ["Admin", "stock a day", "StockADay", "Player 12", "player_3", "support"]) {
      expect(checkNickname(reserved), reserved).toEqual({ ok: false, error: "That name is reserved. Pick another." });
    }
  });
});

describe("vote window", () => {
  it("runs from the close before the pick to a week later", () => {
    // Wednesday pick: Tuesday to the next Tuesday.
    expect(voteWindow("2026-12-02")).toEqual({ start: "2026-12-01", end: "2026-12-08" });
    // Saturday, Sunday and Monday picks start from Friday's close.
    for (const d of ["2026-12-05", "2026-12-06", "2026-12-07"]) {
      expect(voteWindow(d)).toEqual({ start: "2026-12-04", end: "2026-12-11" });
    }
    // A stored start session (a holiday moved it) is used as is.
    expect(voteWindow("2026-12-28", "2026-12-24")).toEqual({ start: "2026-12-24", end: "2026-12-31" });
  });

  it("skips NYSE holidays", () => {
    // Christmas 2026 is a Friday: a Saturday pick runs Fri Dec 18 -> Thu Dec 24.
    expect(voteWindow("2026-12-19")).toEqual({ start: "2026-12-18", end: "2026-12-24" });
    // Monday Dec 28 starts from Thursday Dec 24.
    expect(voteWindow("2026-12-28").start).toBe("2026-12-24");
    expect([...nyseHolidays(2026)].sort()).toEqual([
      "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
      "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    ]);
    expect([...nyseHolidays(2027)].sort()).toEqual([
      "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
      "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    ]);
    expect(isSession("2026-12-24")).toBe(true);
    expect(isSession("2026-12-26")).toBe(false);
  });

  it("looks 90 days ahead for the long vote", () => {
    // Fri Dec 18 + 90 days = Wed Mar 18 2027.
    expect(voteWindow("2026-12-19", null, 90)).toEqual({ start: "2026-12-18", end: "2027-03-18" });
    // A Monday pick after New Year's Day starts on Thu Dec 31; + 90 days = Wed Mar 31.
    expect(voteWindow("2027-01-04", null, 90)).toEqual({ start: "2026-12-31", end: "2027-03-31" });
    // Landing on a weekend: Mon Feb 9 2026 + 90 = Sun May 10 -> Fri May 8.
    expect(voteWindow("2026-02-10", null, 90).end).toBe("2026-05-08");
  });
});
