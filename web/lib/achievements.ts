import { TITLES } from "./xp";

// Achievements (SPEC §5.11): worked out from what is already stored (votes, scores, streaks, XP,
// seasons, names, private leaderboards), so none can be lost. Each has a name, a short
// description, a badge (web/public/achievements/<code>.webp, its frame in the difficulty's colour),
// and a difficulty that sets the XP it is worth.

export type Difficulty = "easy" | "medium" | "hard" | "super";
export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: "Easy", medium: "Medium", hard: "Hard", super: "Super hard",
};
/** XP an achievement is worth, by difficulty, awarded once when it is earned. */
export const ACHIEVEMENT_XP: Record<Difficulty, number> = { easy: 25, medium: 75, hard: 200, super: 500 };

/** What the rules read: one player's totals. */
export interface AchievementStats {
  votes: number;               // every vote, both horizons
  bothWays: boolean;           // voted both horizons on one pick
  bestDaily: number;           // best daily streak
  right: number;               // right calls, both horizons
  bestRight: number;           // best run of 1-week calls right in a row
  right90: number;             // right 90-day calls
  contrarian: number;          // right calls against most of the crowd
  upRight: number;
  downRight: number;
  sectorsRight: number;        // sectors with at least one right call
  bestSector: number;          // most right calls in one sector at 70% or better
  scored: number;              // calls scored up or down, both horizons
  accuracy: number;            // right / scored (0 when none)
  bestFinish: number | null;   // best final rank on a public season board (finished seasons)
  xp: number;
  named: boolean;              // picked a leaderboard name
  hosts: boolean;              // owns a private leaderboard
  boardMembers: number;        // members of the private leaderboard they own
  wrong: number;               // wrong calls, both horizons
  bestWrong: number;           // best run of 1-week calls wrong in a row
  fortuneRight: number;        // right calls on a Fortune 500-sized US company
  streams: number;             // Twitch or Kick channels linked
}

/** Annual revenue of the smallest Fortune 500 company (2025 list), in USD. */
export const FORTUNE_REVENUE = 7.4e9;

export interface Achievement {
  code: string;
  name: string;
  description: string;
  difficulty: Difficulty;
  /** Progress towards the goal: [have, need]; earned when have >= need. */
  progress: (s: AchievementStats) => [number, number];
  /** Words for the progress, for a locked achievement. */
  unit: string;
}

const xpFor = (title: string) => TITLES.find(([t]) => t === title)![1];
const flag = (b: boolean): [number, number] => [b ? 1 : 0, 1];
/** At least `calls` scored calls at `share` accuracy: progress counts the calls, then needs the share. */
const accurate = (s: AchievementStats, calls: number, share: number): [number, number] =>
  s.scored < calls ? [s.scored, calls] : [s.accuracy >= share ? calls : calls - 1, calls];

export const ACHIEVEMENTS: readonly Achievement[] = [
  // Voting
  { code: "first-call", name: "First Call", description: "Cast your first vote.", difficulty: "easy", progress: (s) => [s.votes, 1], unit: "vote" },
  { code: "both-ways", name: "Both Ways", description: "Vote on both horizons of one pick.", difficulty: "easy", progress: (s) => flag(s.bothWays), unit: "" },
  { code: "regular", name: "Regular", description: "Cast 10 votes.", difficulty: "easy", progress: (s) => [s.votes, 10], unit: "votes" },
  { code: "committed", name: "Committed", description: "Cast 100 votes.", difficulty: "medium", progress: (s) => [s.votes, 100], unit: "votes" },
  { code: "devoted", name: "Devoted", description: "Cast 500 votes.", difficulty: "hard", progress: (s) => [s.votes, 500], unit: "votes" },
  // Streaks
  { code: "warm-up", name: "Warm-up", description: "Vote 3 days in a row.", difficulty: "easy", progress: (s) => [s.bestDaily, 3], unit: "days" },
  { code: "week-strong", name: "Week Strong", description: "Vote 7 days in a row.", difficulty: "medium", progress: (s) => [s.bestDaily, 7], unit: "days" },
  { code: "month-strong", name: "Month Strong", description: "Vote 30 days in a row.", difficulty: "hard", progress: (s) => [s.bestDaily, 30], unit: "days" },
  { code: "centurion", name: "Centurion", description: "Vote 100 days in a row.", difficulty: "super", progress: (s) => [s.bestDaily, 100], unit: "days" },
  // Right calls
  { code: "on-the-board", name: "On the Board", description: "Make your first right call.", difficulty: "easy", progress: (s) => [s.right, 1], unit: "right call" },
  { code: "hat-trick", name: "Hat Trick", description: "Get 3 one-week calls right in a row.", difficulty: "medium", progress: (s) => [s.bestRight, 3], unit: "in a row" },
  { code: "long-view", name: "Long View", description: "Get a 90-day call right.", difficulty: "medium", progress: (s) => [s.right90, 1], unit: "right 90-day call" },
  { code: "hot-hand", name: "Hot Hand", description: "Get 7 one-week calls right in a row.", difficulty: "hard", progress: (s) => [s.bestRight, 7], unit: "in a row" },
  { code: "patient-capital", name: "Patient Capital", description: "Get 10 calls of 90 days right.", difficulty: "hard", progress: (s) => [s.right90, 10], unit: "right 90-day calls" },
  { code: "unstoppable", name: "Unstoppable", description: "Get 15 one-week calls right in a row.", difficulty: "super", progress: (s) => [s.bestRight, 15], unit: "in a row" },
  { code: "insider-trader", name: "Insider Trader", description: "Get 20 one-week calls right in a row.", difficulty: "super", progress: (s) => [s.bestRight, 20], unit: "in a row" },
  { code: "fortune", name: "Fortune", description: "Be right on a Fortune 500-sized US company: $7.4 billion or more of yearly revenue.", difficulty: "medium", progress: (s) => [s.fortuneRight, 1], unit: "right call" },
  // Wrong calls
  { code: "rainy-day", name: "Rainy Day", description: "Make your first wrong call.", difficulty: "easy", progress: (s) => [s.wrong, 1], unit: "wrong call" },
  { code: "cramer", name: "Cramer", description: "Get 5 one-week calls wrong in a row.", difficulty: "medium", progress: (s) => [s.bestWrong, 5], unit: "wrong in a row" },
  // The crowd
  { code: "contrarian", name: "Contrarian", description: "Be right when most voters said the other way.", difficulty: "medium", progress: (s) => [s.contrarian, 1], unit: "contrarian call" },
  { code: "lone-wolf", name: "Lone Wolf", description: "Be right against the crowd 10 times.", difficulty: "hard", progress: (s) => [s.contrarian, 10], unit: "contrarian calls" },
  // Skill
  { code: "both-sides", name: "Both Sides", description: "Get 5 Up calls and 5 Down calls right.", difficulty: "medium", progress: (s) => [Math.min(s.upRight, 5) + Math.min(s.downRight, 5), 10], unit: "right (5 up, 5 down)" },
  { code: "well-rounded", name: "Well Rounded", description: "Make right calls in 5 different sectors.", difficulty: "medium", progress: (s) => [s.sectorsRight, 5], unit: "sectors" },
  { code: "sharp", name: "Sharp", description: "Reach 60% accuracy over at least 50 scored calls.", difficulty: "hard", progress: (s) => accurate(s, 50, 0.6), unit: "scored calls at 60%" },
  { code: "specialist", name: "Specialist", description: "Get 10 calls right in one sector, at 70% or better.", difficulty: "hard", progress: (s) => [s.bestSector, 10], unit: "right in one sector at 70%" },
  { code: "oracle", name: "Oracle", description: "Reach 70% accuracy over at least 100 scored calls.", difficulty: "super", progress: (s) => accurate(s, 100, 0.7), unit: "scored calls at 70%" },
  // Seasons
  { code: "podium", name: "Podium", description: "Finish a season in the top 3 of a public board.", difficulty: "hard", progress: (s) => flag(s.bestFinish !== null && s.bestFinish <= 3), unit: "" },
  { code: "champion", name: "Champion", description: "Finish a season first on a public board.", difficulty: "super", progress: (s) => flag(s.bestFinish === 1), unit: "" },
  // Levels
  { code: "promoted", name: "Promoted", description: "Reach Junior Analyst.", difficulty: "easy", progress: (s) => [s.xp, xpFor("Junior Analyst")], unit: "XP" },
  { code: "analyst", name: "Analyst", description: "Reach Equity Analyst.", difficulty: "medium", progress: (s) => [s.xp, xpFor("Equity Analyst")], unit: "XP" },
  { code: "manager", name: "Manager", description: "Reach Portfolio Manager.", difficulty: "hard", progress: (s) => [s.xp, xpFor("Portfolio Manager")], unit: "XP" },
  { code: "legend", name: "Legend", description: "Reach Market Legend.", difficulty: "super", progress: (s) => [s.xp, xpFor("Market Legend")], unit: "XP" },
  // Social
  { code: "named", name: "Named", description: "Pick a leaderboard name.", difficulty: "easy", progress: (s) => flag(s.named), unit: "" },
  { code: "host", name: "Host", description: "Create a private leaderboard.", difficulty: "easy", progress: (s) => flag(s.hosts), unit: "" },
  { code: "streamer", name: "Streamer", description: "Link your Twitch or Kick channel to your account.", difficulty: "easy", progress: (s) => [s.streams, 1], unit: "channel" },
  { code: "full-house", name: "Full House", description: "Have 50 members in your private leaderboard.", difficulty: "hard", progress: (s) => [s.boardMembers, 50], unit: "members" },
];

export interface AchievementState {
  achievement: Achievement;
  earned: boolean;
  have: number;
  need: number;
}

/** Every achievement with whether it is earned and how far along it is, hardest last. */
export function evaluate(s: AchievementStats): AchievementState[] {
  return ACHIEVEMENTS.map((a) => {
    const [have, need] = a.progress(s);
    return { achievement: a, earned: have >= need, have: Math.min(have, need), need };
  });
}

/** The earned achievements not yet recorded as awards, with the XP each is worth. */
export function newAwards(states: AchievementState[], recorded: ReadonlySet<string>): { code: string; xp: number }[] {
  return states
    .filter((st) => st.earned && !recorded.has(st.achievement.code))
    .map((st) => ({ code: st.achievement.code, xp: ACHIEVEMENT_XP[st.achievement.difficulty] }));
}

/** "42 of 100 votes", for a locked achievement. Empty for yes-or-no ones. */
export function progressText(st: AchievementState): string {
  if (st.need === 1 && !st.achievement.unit) return "";
  if (st.need === 1) return `0 of 1 ${st.achievement.unit}`;
  return `${st.have.toLocaleString("en-US")} of ${st.need.toLocaleString("en-US")} ${st.achievement.unit}`;
}
