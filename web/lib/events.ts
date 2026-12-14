// Chart events (filings now, news from milestone 7) and how they become dots (SPEC §5.3).
// Pure functions, unit-tested.
import type { Point } from "@/lib/ranges";

export type EventKind = "filing" | "news";

export interface ChartEvent {
  id: string;        // accession number / article id
  kind: EventKind;
  session: string;   // ISO session date the event is plotted on (§6.1)
  at: string;        // ISO timestamp, UTC
  label: string;     // '8-K', '10-Q', 'News'
  title: string;
  source: string;    // 'SEC EDGAR', publisher
  url: string;
  earnings: boolean; // 8-K item 2.02
}

export interface MarkerGroup {
  id: string;        // `${kind}:${time}`
  kind: EventKind;
  time: string;      // date of the chart point the dot sits on
  events: ChartEvent[]; // oldest first
}

function minusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Index of the first point dated on or after `date`, or -1. Points are sorted by date. */
function firstOnOrAfter(points: Point[], date: string): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] < date) lo = mid + 1;
    else hi = mid;
  }
  return lo < points.length ? lo : -1;
}

/**
 * Groups events into one dot per chart point and kind. On daily ranges a point is a
 * session; on the weekly (Max) range a point is a week's last session, so events group per
 * week. An event whose session has no point of its own (a missing bar) moves to the next
 * point; events outside the points' span are left off the chart.
 * Order: by time, and news before filings on the same point, so the filing dot is drawn
 * above the news dot when the chart stacks them (§5.3: "yellow above").
 */
export function groupEvents(
  events: ChartEvent[], points: Point[], granularity: "daily" | "weekly" = "daily",
): MarkerGroup[] {
  if (points.length === 0) return [];
  // A weekly point stands for the whole week that ends on it.
  const first = granularity === "weekly" ? minusDays(points[0][0], 6) : points[0][0];
  const groups = new Map<string, MarkerGroup>();
  for (const e of events) {
    if (e.session < first) continue;
    const i = firstOnOrAfter(points, e.session);
    if (i === -1) continue;
    const time = points[i][0];
    const id = `${e.kind}:${time}`;
    let g = groups.get(id);
    if (!g) {
      g = { id, kind: e.kind, time, events: [] };
      groups.set(id, g);
    }
    g.events.push(e);
  }
  const order: Record<EventKind, number> = { news: 0, filing: 1 };
  const out = [...groups.values()];
  for (const g of out) g.events.sort((a, b) => a.at.localeCompare(b.at));
  out.sort((a, b) => a.time.localeCompare(b.time) || order[a.kind] - order[b.kind]);
  return out;
}

/** The events on some chart points (both colors), oldest first, for the popover. */
export function eventsAt(groups: MarkerGroup[], times: string[]): ChartEvent[] {
  const wanted = new Set(times);
  return groups
    .filter((g) => wanted.has(g.time))
    .flatMap((g) => g.events)
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** The dot nearest to x (pixels) within `tolerance`. */
export function nearestDot<T extends { x: number }>(dots: T[], x: number, tolerance = 12): T | null {
  let best: { dot: T; d: number } | null = null;
  for (const dot of dots) {
    const d = Math.abs(dot.x - x);
    if (d <= tolerance && (!best || d < best.d)) best = { dot, d };
  }
  return best?.dot ?? null;
}

export interface EventList {
  recent: ChartEvent[];                // the last 12 months, newest first
  older: [year: string, ChartEvent[]][]; // older, by year (newest year first), newest first
}

/** EventLinks: the last 12 months (up to `asOf`) expanded, older events collapsed by year. */
export function splitForList(events: ChartEvent[], asOf: string): EventList {
  const [y, m, d] = asOf.split("-");
  const cutoff = `${Number(y) - 1}-${m}-${d}`;
  const sorted = [...events].sort((a, b) => b.at.localeCompare(a.at));
  const recent = sorted.filter((e) => e.session > cutoff);
  const byYear = new Map<string, ChartEvent[]>();
  for (const e of sorted) {
    if (e.session > cutoff) continue;
    const year = e.session.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), e]);
  }
  return { recent, older: [...byYear.entries()] };
}

/** "Earnings release" for item 2.02 8-Ks, else the form name or "News". */
export function eventType(e: ChartEvent): string {
  return e.earnings ? "Earnings release" : e.label;
}
