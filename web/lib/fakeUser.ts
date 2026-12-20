// The signed-in user, and the e2e stand-in for it (SPEC §5.6). Kept free of server imports so
// the unit tests can load it.
export interface SessionUser {
  id: string; email: string; name: string | null; emailVerified: boolean;
  /** When this session began (ISO), to honour "sign out everywhere"; null if unknown. */
  sessionStart: string | null;
}

/**
 * The fake sign-in cookie holds "<email>|<flag>|<signed in at, ms>", the flag "verified" or
 * empty. Addresses that start with "unverified" begin unverified, so the e2e tests can walk
 * through verification; any other fake address counts as verified.
 */
export function fakeUser(value: string): SessionUser {
  const [email, flag, at] = value.split("|");
  const emailVerified = flag === "verified" || !email.startsWith("unverified");
  const ms = Number(at);
  const sessionStart = at && Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  return { id: `fake:${email}`, email, name: email.split("@")[0], emailVerified, sessionStart };
}

/** The value of a fresh fake sign-in cookie. */
export function fakeCookieValue(email: string, verified: boolean, now = Date.now()): string {
  return `${email}|${verified ? "verified" : ""}|${now}`;
}

/** The code the fake email flows accept (e2e only). */
export const FAKE_CODE = "123456";
