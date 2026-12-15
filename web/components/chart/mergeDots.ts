// Merging event dots that would overlap at the current zoom (SPEC §5.3). Pure, unit-tested.
import type { DotPosition } from "./eventDots";

export const R_SINGLE = 5;
export const R_COUNT = 8;
/** Two merged dots' centers are at least this far apart: two counted dots plus a gap. */
export const DOT_SPACING = 2 * R_COUNT + 2;

/**
 * Per color, from left to right: a dot closer than DOT_SPACING to the current group's center
 * joins the group, which then sits midway between its first and last dot.
 *
 * Measuring from the group's center, not from its last dot, keeps a group from chaining:
 * when there is news on every session, a chain would swallow the whole year into one dot.
 * Here a group spans at most 2 × DOT_SPACING, and the next group starts at least DOT_SPACING
 * from its center, so dots never overlap and each covers a few sessions at most.
 */
export function mergeDots(raw: DotPosition[]): DotPosition[] {
  const out: DotPosition[] = [];
  for (const kind of ["news", "filing"] as const) {
    let cur: (DotPosition & { xs: number[] }) | null = null;
    for (const d of raw.filter((p) => p.kind === kind).sort((a, b) => a.x - b.x)) {
      if (cur && d.x - cur.x < DOT_SPACING) {
        cur.times.push(...d.times);
        cur.xs.push(d.x);
        cur.count += d.count;
        cur.r = R_COUNT;
        cur.y = Math.min(cur.y, d.y);
        cur.x = (cur.xs[0] + cur.xs[cur.xs.length - 1]) / 2;
      } else {
        if (cur) out.push(cur);
        cur = { ...d, times: [...d.times], xs: [d.x] };
      }
    }
    if (cur) out.push(cur);
  }
  return out.map(({ id, kind, times, x, y, r, count }) => ({
    id, kind, times, x, y: Math.max(r + 2, y), r, count,
  }));
}
