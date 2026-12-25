import { describe, expect, it } from "vitest";
import {
  type Notice, type ScoredCall, achievementNotice, callNotice, insiderNotice, isKind, isNew, levelNotices, moveNotices,
  newestFirst, switches,
} from "@/lib/notificationRules";
import { levelStart } from "@/lib/xp";

const call = (c: Partial<ScoredCall> = {}): ScoredCall => ({
  pickDate: "2026-12-09", horizon: 7, ticker: "BRK.B", direction: "up", outcome: "up", startClose: 100, endClose: 102.36,
  xp: 25, at: 1000, ...c,
});

describe("a scored call", () => {
  it("says whether it was right, the move and the XP", () => {
    expect(callNotice(call())).toMatchObject({
      mark: "right", title: "Your 1-week call on BRK.B was right", detail: "You said Up · +2.36% · +25 XP",
      href: "/leaderboard#your-calls", at: 1000,
    });
    expect(callNotice(call({ horizon: 90, direction: "down", xp: 0 }))).toMatchObject({
      mark: "wrong", title: "Your 90-day call on BRK.B was wrong", detail: "You said Down · +2.36%",
    });
  });

  it("says when it was not counted, and does without prices or a name", () => {
    expect(callNotice(call({ outcome: "flat", endClose: 100 }))).toMatchObject({
      mark: "flat", title: "Your 1-week call on BRK.B was not counted", detail: "The price ended where it started",
    });
    expect(callNotice(call({ outcome: "void", startClose: null, endClose: null, ticker: null }))).toMatchObject({
      mark: "void", title: "Your 1-week call on a stock was not counted",
    });
    expect(callNotice(call({ outcome: "down", startClose: null })).detail).toBe("You said Up · it went down");
  });
});

describe("levels", () => {
  const [two, four] = [levelStart(2), levelStart(4)];
  it("says each level when it was reached, and one line for several at once", () => {
    // From 0 XP: level 2 on the first day, nothing on the next, level 4 at once after that.
    const earned = [{ at: 30, xp: four - two - 5 }, { at: 10, xp: two }, { at: 20, xp: 5 }];
    expect(levelNotices(four, earned).map((n) => [n.at, n.title])).toEqual([
      [10, "You reached level 2"], [30, "You reached level 4"],
    ]);
  });
  it("starts from the XP the player already had", () => {
    expect(levelNotices(two + 20, [{ at: 10, xp: 20 }])).toEqual([]);
    expect(levelNotices(four, [])).toEqual([]);
  });
});

it("an achievement has its badge, what it took and its XP; an unknown one is left out", () => {
  expect(achievementNotice("first-call", 5)).toMatchObject({ mark: { achievement: "first-call" }, detail: "Cast your first vote · +25 XP" });
  expect(achievementNotice("no-such-thing", 5)).toBeNull();
});

it("insider trades: who bought and who sold, without a value when the forms gave none", () => {
  const night = { ticker: "KO", buyers: 1, bought: 1_500_000, sellers: 0, sold: 0, at: 5 };
  expect(insiderNotice(night)).toMatchObject({
    title: "Insider trades at KO", detail: "1 insider bought $1.5M of shares", href: "/stock/KO#insiders",
  });
  expect(insiderNotice({ ...night, bought: 0, sellers: 3, sold: 2_000_000 }).detail)
    .toBe("1 insider bought shares · 3 insiders sold $2.0M of shares");
});

describe("large moves", () => {
  const move = (ticker: string, change: number, day = "2026-12-10") => ({ ticker, change, day, at: 5 });
  it("names a single stock", () => {
    expect(moveNotices([move("BRK.B", -0.0512)])).toMatchObject([
      { title: "BRK.B fell 5.1%", detail: "On 10 Dec 2026", href: "/stock/BRK.B#chart" },
    ]);
  });
  it("puts a day's moves on one line, the largest first", () => {
    const notices = moveNotices([
      move("A", 0.05), move("B", -0.2), move("C", 0.06), move("D", 0.07), move("E", 0.08), move("F", 0.09), move("G", 0.1, "2026-12-11"),
    ]);
    expect(notices).toHaveLength(2);
    expect(notices[0]).toMatchObject({
      title: "6 large moves on your watchlist", href: "/watchlist",
      detail: "B −20.0% · F +9.0% · E +8.0% · D +7.0% · C +6.0% and 1 more on 10 Dec 2026",
    });
  });
});

describe("the switches", () => {
  it("are at their defaults unless changed, the blog off; the watchlist is for members", () => {
    expect(switches({}, true)).toEqual({ calls: true, progress: true, invites: true, watchlist: true, blog: false });
    expect(switches({ blog: true, calls: false, watchlist: true, other: 1 }, false))
      .toEqual({ calls: false, progress: true, invites: true, watchlist: false, blog: true });
    expect(switches({ calls: "no" }, true).calls).toBe(true);
  });
  it("know their kinds", () => {
    expect(["calls", "nope", null, 3].map(isKind)).toEqual([true, false, false, false]);
  });
});

it("a call or level seen on the homepage's results card is not new; the rest is, until the list is read", () => {
  const inbox = { seenAt: 100, resultsSeenAt: 200, changed: {} };
  const at = (n: Notice, t: number) => ({ ...n, at: t });
  const [scored, badge] = [callNotice(call()), achievementNotice("first-call", 0)!];
  expect([150, 200, 201].map((t) => isNew(at(scored, t), inbox))).toEqual([false, false, true]);
  expect([100, 101, 201].map((t) => isNew(at(badge, t), inbox))).toEqual([false, true, true]);
  expect(newestFirst([at(scored, 1), at(badge, 3), at(scored, 3)]).map((n) => [n.at, n.mark])).toEqual([
    [3, { achievement: "first-call" }], [3, "right"], [1, "right"],
  ]);
});
