import "server-only";
import { cookies } from "next/headers";
import { verifyValue } from "./auth";
import { isDemo } from "./demo";
import { neonAuth } from "./neonAuth";

// Who is signed in (SPEC §5.6). Neon Auth in real use; the e2e tests sign in with a signed
// test cookie instead (AUTH_FAKE=1), which is refused on Vercel whatever the variable says.
export const FAKE_COOKIE = "sad_fake_user";

export interface SessionUser { id: string; email: string; name: string | null }

export function fakeAuth(): boolean {
  return process.env.AUTH_FAKE === "1" && !process.env.VERCEL;
}

/** Accounts are off on the demo and until Neon Auth is configured: everyone sees everything. */
export function accountsEnabled(): boolean {
  return !isDemo() && (fakeAuth() || !!process.env.NEON_AUTH_BASE_URL);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  if (fakeAuth()) {
    const token = (await cookies()).get(FAKE_COOKIE)?.value;
    const email = await verifyValue(token, process.env.SESSION_SECRET ?? "");
    return email ? { id: `fake:${email}`, email, name: email.split("@")[0] } : null;
  }
  const { data } = await neonAuth().getSession();
  const u = data?.user;
  return u ? { id: u.id, email: u.email, name: u.name || null } : null;
}
