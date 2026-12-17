// Metric 7 (SPEC §6.3): the stocks that move most alike and most against this one, as
// jobs.analytics stores them. Pure helpers, unit-tested.
import type { CorrelationLists, CorrelationMetrics, CorrelationPeer } from "@/lib/analytics";

/** Every security id in the lists, once, for looking up names. */
export function peerIds(m: CorrelationMetrics | undefined): number[] {
  if (!m || m.status !== "ok") return [];
  const lists = [m.raw, m.adjusted].filter((l): l is CorrelationLists => l != null);
  return [...new Set(lists.flatMap((l) => [...l.most, ...l.least].map((p) => p[0])))];
}

/** 0.8234 -> "0.82", -0.153 -> "−0.15" (a true minus sign). */
export function formatRho(v: number): string {
  const s = Math.abs(v).toFixed(2);
  return v < 0 && s !== "0.00" ? `−${s}` : s;
}

/** The "against" list says so when nothing actually moved against the stock. */
export function leastNote(least: CorrelationPeer[], ticker: string): string | null {
  if (!least.length || least.some((p) => p[2] < 0)) return null;
  return `No stock moved against ${ticker}: these are the least related.`;
}
