import type { Horizon } from "./voteDates";
import type { Direction, Outcome } from "./votes";
import { type Level, levelFor } from "./xp";

// The results reveal (SPEC §5.11): what the homepage says about a player's newly scored calls.
// Pure, so unit tests and the card itself can load it; lib/reveal.ts reads the data.

/** Calls drawn in full; the rest are counted in one line. */
export const SHOWN = 3;

export interface RevealCall {
  pickDate: string;
  horizon: Horizon;
  ticker: string | null;
  direction: Direction;
  outcome: Outcome;
  startClose: number | null;
  endClose: number | null;
  endSession: string | null;    // the session whose close decided it
  path: number[];               // each close's change from the first (0.02 = +2%), 0 first
  xp: number;                   // all this call earned once scored
  contrarian: number;           // of which: for going against the crowd
  streak: number;               // of which: for a run of right 1-week calls
}

export interface RevealRank {
  rank: number;                 // on the lifetime XP board, now
  players: number;
  before: number | null;        // before the first of these closes; null if not on the board then
  since: string;                // the day of that close
}

export interface Reveal {
  calls: RevealCall[];          // every new result, the latest first
  xp: number;                   // the player's total now
  rank: RevealRank | null;      // null when the calls earned nothing
  through: string;              // the last result's time: what "seen" is set to
}

export type Verdict = "right" | "wrong" | "flat" | "void";

export function verdict(c: Pick<RevealCall, "direction" | "outcome">): Verdict {
  if (c.outcome === "flat" || c.outcome === "void") return c.outcome;
  return c.outcome === c.direction ? "right" : "wrong";
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  right: "Right", wrong: "Wrong", flat: "Flat: not counted", void: "No prices: not counted",
};

export interface Tally { right: number; wrong: number; uncounted: number }

export function tally(calls: Pick<RevealCall, "direction" | "outcome">[]): Tally {
  const t: Tally = { right: 0, wrong: 0, uncounted: 0 };
  for (const c of calls) {
    const v = verdict(c);
    if (v === "right" || v === "wrong") t[v]++;
    else t.uncounted++;
  }
  return t;
}

/** "2 right, 1 wrong, 1 not counted", without the zeros. */
export function tallyText(t: Tally): string {
  return [[t.right, "right"], [t.wrong, "wrong"], [t.uncounted, "not counted"]]
    .filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(", ");
}

/** The stock's change over the call: 0.0236 = +2.36%; null without both closes. */
export function change(c: Pick<RevealCall, "startClose" | "endClose">): number | null {
  return c.startClose && c.endClose !== null ? c.endClose / c.startClose - 1 : null;
}

/**
 * The closes a call ran over, as changes from its first. The ends are the two closes it was scored
 * on; those between are scaled to the first, so a later split changes nothing.
 */
export function movePath(
  start: number | null, end: number | null, between: { date: string; close: number }[],
  startSession: string | null, endSession: string | null,
): number[] {
  if (!start || end === null || !startSession || !endSession) return [];
  const base = between.find((p) => p.date === startSession)?.close;
  const middle = base
    ? between.filter((p) => p.date > startSession && p.date < endSession).map((p) => p.close / base - 1)
    : [];
  return [0, ...middle, end / start - 1];
}

export interface Line {
  d: string;        // an SVG path in a 100 x 100 box
  zero: number;     // the first close's height in it (0 = top)
  end: number;      // the last one's
}

/** The path as a line in a 100 x 100 box, with room for the end dot. */
export function drawLine(path: number[]): Line | null {
  if (path.length < 2) return null;
  const lo = Math.min(...path);
  const hi = Math.max(...path);
  const PAD = 12;
  const y = (v: number) => (hi === lo ? 50 : PAD + ((hi - v) / (hi - lo)) * (100 - 2 * PAD));
  const at = (v: number, i: number) => `${round((i / (path.length - 1)) * 100)} ${round(y(v))}`;
  return { d: `M${path.map(at).join("L")}`, zero: round(y(0)), end: round(y(path[path.length - 1])) };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The XP the calls earned once scored. */
export const tallyXp = (calls: Pick<RevealCall, "xp">[]) => calls.reduce((sum, c) => sum + c.xp, 0);

/** The level before and after the calls' XP, and whether they reached a new one. */
export function levelChange(xp: number, gained: number): { before: Level; after: Level; up: boolean } {
  const before = levelFor(xp - gained);
  const after = levelFor(xp);
  return { before, after, up: after.level > before.level };
}

/** Places gained on the XP board since before these calls; 0 when none, or not known. */
export function placesUp(rank: RevealRank | null): number {
  return rank && rank.before !== null ? Math.max(0, rank.before - rank.rank) : 0;
}
