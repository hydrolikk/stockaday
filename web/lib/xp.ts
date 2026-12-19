// XP and levels (SPEC §5.11). Pure, so unit tests and client components can load it. The values
// copy shared/xp.json, which the jobs read; tests/xp.test.ts checks that both agree.

export const XP = {
  vote: 10,
  right: { 7: 25, 90: 60 },
  contrarian: { 7: 12, 90: 30 },
  dailyStreak: { from: 3, step: 5, max: 25 },
  rightStreak: { from: 3, step: 10, max: 30 },
  milestones: { 7: 50, 30: 150, 100: 500 },
} as const;

/** Each title and the XP it starts at; the last one runs up to TOP. */
export const TITLES: readonly (readonly [string, number])[] = [
  ["Market Rookie", 0],
  ["Junior Analyst", 250],
  ["Research Associate", 750],
  ["Equity Analyst", 1500],
  ["Senior Analyst", 3000],
  ["Portfolio Manager", 6000],
  ["Managing Director", 12000],
  ["Chief Investment Officer", 25000],
  ["Market Legend", 50000],
];
export const TOP = 100000;
/** Levels within each title, shown as I to V. */
export const SUB_LEVELS = 5;
export const MAX_LEVEL = TITLES.length * SUB_LEVELS;

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export interface Level {
  level: number;          // 1..MAX_LEVEL
  titleIndex: number;     // into TITLES
  title: string;          // "Equity Analyst"
  name: string;           // "Equity Analyst III"
  xp: number;
  floor: number;          // XP this level starts at
  next: number | null;    // XP the next level starts at; null at the top
  progress: number;       // 0..1 of the way to the next level
}

/** XP at which a level (1-based) starts: each title's span is split evenly into SUB_LEVELS. */
export function levelStart(level: number): number {
  const i = Math.floor((level - 1) / SUB_LEVELS);
  const sub = (level - 1) % SUB_LEVELS;
  const from = TITLES[i][1];
  const to = i + 1 < TITLES.length ? TITLES[i + 1][1] : TOP;
  return from + Math.round(((to - from) * sub) / SUB_LEVELS);
}

export function levelFor(xpIn: number): Level {
  const xp = Math.max(0, Math.floor(xpIn));
  let level = 1;
  while (level < MAX_LEVEL && levelStart(level + 1) <= xp) level++;
  const titleIndex = Math.floor((level - 1) / SUB_LEVELS);
  const title = TITLES[titleIndex][0];
  const floor = levelStart(level);
  const next = level < MAX_LEVEL ? levelStart(level + 1) : null;
  return {
    level, titleIndex, title, name: `${title} ${ROMAN[(level - 1) % SUB_LEVELS]}`, xp, floor, next,
    progress: next === null ? 1 : (xp - floor) / (next - floor),
  };
}

export const formatXp = (n: number) => `${n.toLocaleString("en-US")} XP`;
