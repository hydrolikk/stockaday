import "server-only";
import { cookies } from "next/headers";
import { verifyValue } from "./auth";
import { isDemo } from "./demo";
import { type SessionUser, fakeUser } from "./fakeUser";
import { neonAuth } from "./neonAuth";

// Who is signed in (SPEC §5.6). Neon Auth in real use; the e2e tests sign in with a signed
// test cookie instead (AUTH_FAKE=1), which is refused on Vercel whatever the variable says.
export const FAKE_COOKIE = "sad_fake_user";

export { FAKE_CODE, fakeCookieValue, fakeUser, type SessionUser } from "./fakeUser";

export function fakeAuth(): boolean {
  return process.env.AUTH_FAKE === "1" && !process.env.VERCEL;
}

/** Accounts are off on the demo and until Neon Auth is configured: everyone sees everything. */
export function accountsEnabled(): boolean {
  return !isDemo() && (fakeAuth() || !!process.env.NEON_AUTH_BASE_URL);
}

/** "Continue with Google" shows, and its endpoints answer, only once the site turns it on. */
export function googleSignIn(): boolean {
  return accountsEnabled() && process.env.GOOGLE_SIGN_IN === "1";
}

export async function getSessionUser(): Promise<SessionUser | null> {
  if (fakeAuth()) {
    const token = (await cookies()).get(FAKE_COOKIE)?.value;
    const value = await verifyValue(token, process.env.SESSION_SECRET ?? "");
    return value ? fakeUser(value) : null;
  }
  const { data } = await neonAuth().getSession();
  const u = data?.user;
  if (!u) return null;
  const started = data?.session?.createdAt;
  return {
    id: u.id, email: u.email, name: u.name || null, emailVerified: !!u.emailVerified,
    sessionStart: started ? new Date(started).toISOString() : null,
  };
}

/**
 * Whether the user's email is verified, asking Neon Auth afresh: the session cookie caches the
 * user for a few minutes, so it can still say "unverified" just after the code was entered.
 */
export async function emailVerifiedNow(user: SessionUser): Promise<boolean> {
  if (user.emailVerified || fakeAuth()) return user.emailVerified;
  const { data } = await neonAuth().getSession({ query: { disableCookieCache: "true" } });
  return !!data?.user?.emailVerified;
}
