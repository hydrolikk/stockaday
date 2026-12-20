import "server-only";
import { neonAuth } from "./neonAuth";
import { fakeAuth } from "./session";

// What the admin dashboard asks of Neon Auth (SPEC §5.6): ban a sign-in, end its sessions, or
// remove it. Neon Auth runs these as the signed-in admin, whose Neon Auth role must be "admin".
// Under the e2e fake sign-in there is nothing to ask, and our own tables do the rest.

type Reply = { error?: { message?: string; status?: number } | null } | null | undefined;

function failure(what: string, r: Reply): string | null {
  const e = r?.error;
  if (!e) return null;
  if (e.status === 401 || e.status === 403) {
    return `Neon Auth refused to ${what}: your Neon Auth account needs the admin role.`;
  }
  return `Neon Auth could not ${what}${e.message ? `: ${e.message}` : "."}`;
}

async function call(what: string, run: () => Promise<Reply>): Promise<string | null> {
  if (fakeAuth()) return null;
  try {
    return failure(what, await run());
  } catch (err) {
    return `Neon Auth could not ${what}: ${(err as Error).message}`;
  }
}

export const banSignIn = (userId: string, reason: string | null) =>
  call("ban the sign-in", () => neonAuth().admin.banUser({ userId, banReason: reason ?? undefined }));

export const unbanSignIn = (userId: string) =>
  call("lift the ban", () => neonAuth().admin.unbanUser({ userId }));

export const endSessions = (userId: string) =>
  call("end the sessions", () => neonAuth().admin.revokeUserSessions({ userId }));

export const removeSignIn = (userId: string) =>
  call("remove the sign-in", () => neonAuth().admin.removeUser({ userId }));
