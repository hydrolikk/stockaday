// Types and arithmetic for picks, shared by the server code (lib/picks.ts) and the tests.

export type PickMethod = "random" | "fallback_hash" | "manual";

export interface PastPick {
  date: string;
  method: PickMethod;
  stored: boolean;
  ticker: string;
  securityName: string;
  active: boolean;
  delistedOn: string | null;
  baseDate: string | null;   // last session before the pick date
  baseClose: number | null;
  lastDate: string | null;   // latest session
  lastClose: number | null;
}

/**
 * Close-to-close return from the last session before the pick date to the latest session:
 * what the stock did since it was featured. Null when no session has closed since.
 */
export function returnSincePick(p: PastPick): number | null {
  if (p.baseClose == null || p.lastClose == null || !p.baseDate || !p.lastDate) return null;
  if (p.lastDate <= p.baseDate || p.baseClose <= 0) return null;
  return p.lastClose / p.baseClose - 1;
}
