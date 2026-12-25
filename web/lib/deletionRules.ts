// Deleting one's own account (SPEC §5.6). Pure, unit-tested; lib/deleteAccount.ts does the work.

/**
 * How recent a sign-in must be to delete the account. Neon Auth asks for one less than a day old;
 * the hour in between keeps a form opened just in time from being refused.
 */
export const RECENT_HOURS = 23;

export function recentSignIn(sessionStart: string | null, now = Date.now()): boolean {
  if (!sessionStart) return false;
  return now - Date.parse(sessionStart) < RECENT_HOURS * 3_600_000;
}

/** Whether the typed address is the account's: spaces around it and capitals do not matter. */
export function sameEmail(typed: unknown, email: string): boolean {
  return typeof typed === "string" && typed.trim().toLowerCase() === email.trim().toLowerCase();
}

export const TOO_OLD = "the sign-in is too old";

export interface SelfRemovalReply {
  data?: { success?: boolean; message?: string } | null;
  error?: { code?: string; status?: number; message?: string } | null;
}

/**
 * Reads Neon Auth's answer to "delete my sign-in": null once it is gone, else why not (TOO_OLD when
 * signing in again is enough). An answer that only promises an email has deleted nothing.
 */
export function selfRemoval(r: SelfRemovalReply | null | undefined): string | null {
  const e = r?.error;
  if (e) {
    if (e.status === 401 || /expired|fresh/i.test(`${e.code} ${e.message}`)) return TOO_OLD;
    return `Neon Auth answered ${[e.status, e.code, e.message].filter(Boolean).join(" ") || "with an error"}`;
  }
  if (!r?.data?.success) return "Neon Auth did not confirm it";
  return /email/i.test(r.data.message ?? "") ? "Neon Auth sent a confirmation email instead" : null;
}
