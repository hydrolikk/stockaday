// When a vote on a pick is scored (SPEC §5.11). Pure, so unit tests can load it. The jobs use the
// stored trading calendar (^GSPC sessions); here, for dates not stored yet, weekdays less the
// regular NYSE holidays stand in. A one-off closing (a national day of mourning) may still make
// the score come a session earlier than shown.

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** The n-th (1-based; -1 = last) given weekday (0 = Sunday) of a month. */
function nthWeekday(y: number, m: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return iso(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(y, m, 0));
  return iso(y, m, lastDay.getUTCDate() - ((lastDay.getUTCDay() - weekday + 7) % 7));
}

/** Saturday holidays are observed on Friday, Sunday ones on Monday. */
function observed(d: string): string {
  const day = new Date(`${d}T00:00:00Z`).getUTCDay();
  return day === 6 ? addDays(d, -1) : day === 0 ? addDays(d, 1) : d;
}

function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** The regular NYSE full-day holidays of year y. */
export function nyseHolidays(y: number): Set<string> {
  const days = [
    observed(iso(y, 1, 1)), nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), addDays(easter(y), -2),
    nthWeekday(y, 5, 1, -1), observed(iso(y, 7, 4)), nthWeekday(y, 9, 1, 1), nthWeekday(y, 11, 4, 4),
    observed(iso(y, 12, 25)),
  ];
  if (y >= 2022) days.push(observed(iso(y, 6, 19)));
  // New Year's Day on a Saturday is not moved back into December.
  return new Set(days.filter((d) => d.startsWith(String(y))));
}

export function isSession(d: string): boolean {
  const day = new Date(`${d}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6 && !nyseHolidays(Number(d.slice(0, 4))).has(d);
}

function lastSessionBefore(d: string): string {
  let p = addDays(d, -1);
  while (!isSession(p)) p = addDays(p, -1);
  return p;
}

/** How far ahead each vote looks, in calendar days (SPEC §5.11). */
export const HORIZONS = [7, 90] as const;
export type Horizon = (typeof HORIZONS)[number];
export const HORIZON_LABEL: Record<Horizon, string> = { 7: "1 week", 90: "90 days" };
export const HORIZON_ADJECTIVE: Record<Horizon, string> = { 7: "1-week", 90: "90-day" }; // "1-week call"

export function isHorizon(v: unknown): v is Horizon {
  return HORIZONS.includes(v as Horizon);
}

/**
 * The two sessions a pick on `pickDate` is scored on: the close before it, and the last close
 * on or before `days` calendar days after that.
 */
export function voteWindow(pickDate: string, startSession?: string | null, days: number = 7): { start: string; end: string } {
  const start = startSession ?? lastSessionBefore(pickDate);
  return { start, end: lastSessionBefore(addDays(start, days + 1)) };
}

/** When voting on a pick ends: the next midnight UTC (pick dates are UTC dates), in ms. */
export function voteClosesAt(pickDate: string): number {
  return Date.parse(`${addDays(pickDate, 1)}T00:00:00Z`);
}

/** Time left to vote, for the box: "5 h 12 min", "42 min", "under a minute"; null once over. */
export function formatTimeLeft(ms: number): string | null {
  if (ms <= 0) return null;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "under a minute";
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}

/**
 * Why a call is scored on `end`, for the vote box's "When is it scored?": the days run from the starting
 * close, not from the vote, and a day without trading falls back to the close before it.
 */
export function whyScoredOn(start: string, end: string, days: Horizon, format: (d: string) => string): string {
  const lead = `The ${days} days run from the last close before the pick day, ${format(start)}`;
  const target = addDays(start, days);
  if (target === end) return `${lead}, so they end on ${format(end)}.`;
  const day = new Date(`${target}T00:00:00Z`).getUTCDay();
  const what = day === 6 ? "a Saturday" : day === 0 ? "a Sunday" : "a day the market is closed";
  return `${lead}, and end on ${format(target)}, ${what}. The last close before it counts: ${format(end)}.`;
}

/** The crowd's split for the bar: whole percentages that add up to 100 (null with no votes). */
export function crowdSplit(up: number, down: number): { total: number; up: number; down: number } | null {
  const total = up + down;
  if (!total) return null;
  const upPct = Math.round((up / total) * 100);
  return { total, up: upPct, down: 100 - upPct };
}
