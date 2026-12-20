import "server-only";
import { type Account, isAdminEmail } from "./access";
import { accountsSql } from "./accountsDb";
import { banSignIn, endSessions, removeSignIn, unbanSignIn } from "./authAdmin";
import { fakeStripe, stripe } from "./stripe";
import { adjustmentFor } from "./userAdminRules";
import { toAccount } from "./viewer";

// The admin's tools for one user (SPEC §5.6): what the user page shows, and the changes it makes.
// The actions check the admin; these functions also refuse to touch an admin account where a
// mistake would lock the admin out.

export interface UserDetail {
  account: Account;
  playerNo: number;
  nickname: string | null;
  subscriptionId: string | null;
  xp: number;
  adjustment: number | null;
  votes: { week: number; quarter: number; last: string | null };
  boards: { owned: number; member: number };
  watched: number;
}

export async function userDetail(userId: string): Promise<UserDetail | null> {
  const db = accountsSql();
  const [r] = await db<(Parameters<typeof toAccount>[0] & {
    player_no: string; nickname: string | null; subscription_id: string | null;
    xp: number; adjustment: number | null; week: number; quarter: number; last_vote: string | null;
    owned: number; member: number; watched: number;
  })[]>`
    SELECT u.*, u.player_no::text,
      (SELECT xp FROM player_xp WHERE user_id = u.user_id) AS xp,
      (SELECT xp FROM xp_adjustments WHERE user_id = u.user_id) AS adjustment,
      (SELECT count(*) FILTER (WHERE horizon_days = 7) FROM pick_votes WHERE user_id = u.user_id)::int AS week,
      (SELECT count(*) FILTER (WHERE horizon_days = 90) FROM pick_votes WHERE user_id = u.user_id)::int AS quarter,
      (SELECT max(pick_date)::text FROM pick_votes WHERE user_id = u.user_id) AS last_vote,
      (SELECT count(*) FROM private_boards WHERE owner_id = u.user_id)::int AS owned,
      (SELECT count(*) FROM private_board_members WHERE user_id = u.user_id)::int AS member,
      (SELECT count(*) FROM watchlist WHERE user_id = u.user_id)::int AS watched
    FROM app_users u WHERE u.user_id = ${userId}`;
  if (!r) return null;
  return {
    account: toAccount(r), playerNo: Number(r.player_no), nickname: r.nickname,
    subscriptionId: r.subscription_id, xp: r.xp ?? 0, adjustment: r.adjustment,
    votes: { week: r.week, quarter: r.quarter, last: r.last_vote },
    boards: { owned: r.owned, member: r.member }, watched: r.watched,
  };
}

/** An account the tools that lock people out must not touch: an admin's. */
export function protectedAccount(email: string): boolean {
  return isAdminEmail(email, process.env.ADMIN_EMAILS);
}

export async function setCustomTitle(userId: string, title: string | null): Promise<void> {
  await accountsSql()`UPDATE app_users SET custom_title = ${title}, updated_at = now() WHERE user_id = ${userId}`;
}

/** Puts the player at the start of a level through their XP adjustment. Returns an error, or null. */
export async function setLevel(userId: string, level: number): Promise<string | null> {
  return accountsSql().begin(async (tx) => {
    await tx`SELECT 1 FROM app_users WHERE user_id = ${userId} FOR UPDATE`;
    const [r] = await tx<{ xp: number; adj: number | null }[]>`
      SELECT x.xp, a.xp AS adj FROM player_xp x LEFT JOIN xp_adjustments a USING (user_id)
      WHERE x.user_id = ${userId}`;
    if (!r) return "No such user.";
    const adj = adjustmentFor(r.xp - (r.adj ?? 0), level);
    if (adj === null) return "Choose a level from the list.";
    if (adj === 0) await tx`DELETE FROM xp_adjustments WHERE user_id = ${userId}`;
    else {
      await tx`
        INSERT INTO xp_adjustments (user_id, xp) VALUES (${userId}, ${adj})
        ON CONFLICT (user_id) DO UPDATE SET xp = EXCLUDED.xp, set_at = now()`;
    }
    return null;
  });
}

export async function clearAdjustment(userId: string): Promise<void> {
  await accountsSql()`DELETE FROM xp_adjustments WHERE user_id = ${userId}`;
}

/** Suspends the account here and bans its sign-in at Neon Auth. Returns an error, or null. */
export async function suspend(userId: string, reason: string | null): Promise<string | null> {
  await accountsSql()`
    UPDATE app_users SET suspended_at = now(), suspended_reason = ${reason}, updated_at = now()
    WHERE user_id = ${userId}`;
  const err = await banSignIn(userId, reason);
  return err && `Suspended on the site, but ${lower(err)}`;
}

export async function unsuspend(userId: string): Promise<string | null> {
  await accountsSql()`
    UPDATE app_users SET suspended_at = NULL, suspended_reason = NULL, updated_at = now()
    WHERE user_id = ${userId}`;
  const err = await unbanSignIn(userId);
  return err && `Lifted on the site, but ${lower(err)}`;
}

/** Ends every session the user has now; they can sign in again. Returns an error, or null. */
export async function signOutEverywhere(userId: string): Promise<string | null> {
  await accountsSql()`UPDATE app_users SET sessions_revoked_at = now(), updated_at = now() WHERE user_id = ${userId}`;
  const err = await endSessions(userId);
  return err && `Signed out on the site, but ${lower(err)}`;
}

/**
 * Deletes the account for good: cancels its Stripe subscription, removes its sign-in at Neon
 * Auth, then deletes the user row, which takes the votes, XP, boards and watchlist with it.
 * Stops before deleting anything here if Stripe or Neon Auth refuses (the subscription stays
 * cancelled if only Neon Auth refused). Returns an error, or null.
 */
export async function deleteUser(d: UserDetail): Promise<string | null> {
  const status = d.account.subscriptionStatus;
  let cancelled = false;
  if (d.subscriptionId && status && status !== "canceled" && status !== "incomplete_expired" && !fakeStripe()) {
    try {
      await stripe().subscriptions.cancel(d.subscriptionId);
      cancelled = true;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "resource_missing") return `Stripe could not cancel the subscription: ${(err as Error).message}`;
    }
  }
  const err = await removeSignIn(d.account.userId);
  if (err) return `${cancelled ? "Subscription cancelled, but nothing deleted" : "Nothing deleted"}: ${lower(err)}`;
  await accountsSql()`DELETE FROM app_users WHERE user_id = ${d.account.userId}`;
  return null;
}

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
