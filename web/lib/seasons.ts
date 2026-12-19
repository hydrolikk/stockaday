// Leaderboard seasons (SPEC §5.11): calendar quarters, Q1 = 1 Jan to 31 Mar. Pure, so unit tests
// and client components can load it. A vote counts in the quarter of the close that decides it;
// XP counts in the quarter it is earned.

export interface Season {
  key: string;     // "2027-q1"
  label: string;   // "Q1 2027"
  start: string;   // first day, YYYY-MM-DD
  end: string;     // last day
}

/** The first season: votes opened in December 2026. */
export const FIRST_SEASON = "2026-q4";
/** The value of ?s= for the lifetime boards. */
export const LIFETIME = "all";

const pad = (n: number) => String(n).padStart(2, "0");
const LAST_DAY = [31, 30, 30, 31]; // of March, June, September, December

export function season(year: number, q: number): Season {
  const m = (q - 1) * 3 + 1;
  return {
    key: `${year}-q${q}`, label: `Q${q} ${year}`,
    start: `${year}-${pad(m)}-01`, end: `${year}-${pad(m + 2)}-${LAST_DAY[q - 1]}`,
  };
}

/** The season holding a date (YYYY-MM-DD). */
export function seasonOf(date: string): Season {
  const [y, m] = date.split("-").map(Number);
  return season(y, Math.floor((m - 1) / 3) + 1);
}

/** The season for a ?s= key, or null if it is not one (or is before FIRST_SEASON or after today's). */
export function parseSeason(key: string | undefined, today: string): Season | null {
  const m = /^(\d{4})-q([1-4])$/.exec(key ?? "");
  if (!m) return null;
  const s = season(Number(m[1]), Number(m[2]));
  return s.key >= FIRST_SEASON && s.start <= today ? s : null;
}

/** Every season from FIRST_SEASON to today's, newest first. */
export function seasonsUpTo(today: string): Season[] {
  const out: Season[] = [];
  // Keys sort in time order ("2026-q4" < "2027-q1").
  for (let s = seasonOf(today); s.key >= FIRST_SEASON; s = previous(s)) out.push(s);
  return out;
}

function parseKey(key: string): [number, number] {
  const [y, q] = key.split("-q").map(Number);
  return [y, q];
}

function previous(s: Season): Season {
  const [y, q] = parseKey(s.key);
  return q === 1 ? season(y - 1, 4) : season(y, q - 1);
}

/** Whole days left in a season after `today`, counting its last day (0 once it is over). */
export function daysLeft(s: Season, today: string): number {
  const ms = Date.parse(`${s.end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86400000) + 1);
}
