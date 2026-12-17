// The signed-in user, and the e2e stand-in for it (SPEC §5.6). Kept free of server imports so
// the unit tests can load it.
export interface SessionUser { id: string; email: string; name: string | null; emailVerified: boolean }

/**
 * The fake sign-in cookie holds "<email>" or "<email>|verified". Addresses that start with
 * "unverified" begin unverified, so the e2e tests can walk through verification; any other
 * fake address counts as verified.
 */
export function fakeUser(value: string): SessionUser {
  const [email, flag] = value.split("|");
  const emailVerified = flag === "verified" || !email.startsWith("unverified");
  return { id: `fake:${email}`, email, name: email.split("@")[0], emailVerified };
}

/** The code the fake email flows accept (e2e only). */
export const FAKE_CODE = "123456";
