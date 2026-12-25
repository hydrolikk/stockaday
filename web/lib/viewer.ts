import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { type Account, hasPremium, isAdmin, sessionBlock } from "./access";
import { accountsSql } from "./accountsDb";
import { PREVIEW_COOKIE, type Preview, previewAs, previewKind } from "./preview";
import { type SessionUser, accountsEnabled, getSessionUser, sessionStillThere } from "./session";

// The visitor as one page render sees them (SPEC §5.6). With accounts off (the demo, or before
// Neon Auth is set up) everyone sees everything, exactly as before accounts existed.
export interface Viewer {
  accounts: boolean;
  user: SessionUser | null;
  account: Account | null;
  admin: boolean;
  premium: boolean;
  /** Set while an admin sees the site as someone else: the rest is then what that person would get. */
  preview?: Preview;
  /** Signed in, but suspended or signed out everywhere by an admin: treated as a visitor. */
  blocked?: { kind: "suspended" | "signed-out"; reason: string | null };
}

const OPEN: Viewer = { accounts: false, user: null, account: null, admin: false, premium: true };
const VISITOR: Viewer = { accounts: true, user: null, account: null, admin: false, premium: false };

type Row = {
  user_id: string; email: string; name: string | null; approved: boolean; premium_override: boolean;
  streamer?: boolean; // absent until migration 0034 has run
  show_pictures?: boolean; // absent until migration 0035 has run
  stripe_customer_id: string | null; subscription_status: string | null;
  current_period_end: Date | null; created_at: Date; last_seen_at: Date;
  custom_title: string | null; suspended_at: Date | null; suspended_reason: string | null;
  sessions_revoked_at: Date | null; results_seen_at: Date;
  notifications_seen_at?: Date; notify?: Record<string, unknown>; // absent until migration 0037 has run
};

/** Postgres keeps microseconds, a JS Date drops them: rounded up, as the notices' own times are. */
const endOfMs = (d: Date) => d.getTime() + 1;

export function toAccount(r: Row): Account {
  return {
    userId: r.user_id, email: r.email, name: r.name, approved: r.approved,
    premiumOverride: r.premium_override, streamer: r.streamer ?? false,
    showPictures: r.show_pictures ?? true, stripeCustomerId: r.stripe_customer_id,
    subscriptionStatus: r.subscription_status,
    currentPeriodEnd: r.current_period_end?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(), lastSeenAt: r.last_seen_at.toISOString(),
    customTitle: r.custom_title, suspendedAt: r.suspended_at?.toISOString() ?? null,
    suspendedReason: r.suspended_reason, sessionsRevokedAt: r.sessions_revoked_at?.toISOString() ?? null,
    notifications: r.notifications_seen_at && r.notify
      ? { seenAt: endOfMs(r.notifications_seen_at), resultsSeenAt: endOfMs(r.results_seen_at), changed: r.notify } : null,
  };
}

/**
 * The account row for a signed-in user, created on their first visit. A new account is
 * approved (may subscribe) when sign-ups are open, its email was invited, or it is an admin;
 * otherwise it waits for an admin. last_seen_at is written at most every ten minutes. Null for a
 * session that outlived its deleted account: it must not bring the account back.
 */
async function ensureAccount(u: SessionUser, admin: boolean): Promise<Account | null> {
  const sql = accountsSql();
  const found = await sql<Row[]>`SELECT * FROM app_users WHERE user_id = ${u.id}`;
  if (found.length) {
    const r = found[0];
    if (Date.now() - r.last_seen_at.getTime() > 10 * 60_000 || r.email !== u.email) {
      const [n] = await sql<Row[]>`
        UPDATE app_users SET last_seen_at = now(), email = ${u.email},
          approved = approved OR ${admin}, updated_at = now()
        WHERE user_id = ${u.id} RETURNING *`;
      return toAccount(n ?? r);
    }
    return toAccount(r);
  }
  if (!(await sessionStillThere())) return null;
  const [r] = await sql<Row[]>`
    INSERT INTO app_users (user_id, email, name, approved)
    VALUES (${u.id}, ${u.email}, ${u.name}, ${admin}
      OR EXISTS (SELECT 1 FROM invites WHERE lower(email) = lower(${u.email}))
      OR coalesce((SELECT value = 'true'::jsonb FROM app_settings WHERE key = 'signups_open'), false))
    ON CONFLICT (user_id) DO UPDATE SET last_seen_at = now()
    RETURNING *`;
  return toAccount(r);
}

/**
 * Who is really here, whatever an admin is previewing. Only the admin pages ask this; every other
 * page asks getViewer.
 */
export const getRealViewer = cache(async (): Promise<Viewer> => {
  if (!accountsEnabled()) return OPEN;
  const user = await getSessionUser();
  if (!user) return VISITOR;
  const admin = isAdmin(user, process.env.ADMIN_EMAILS);
  const account = await ensureAccount(user, admin);
  if (!account) return VISITOR;
  const block = sessionBlock(account, user.sessionStart, admin);
  if (block) {
    return { ...VISITOR, blocked: { kind: block, reason: block === "suspended" ? account.suspendedReason : null } };
  }
  return { accounts: true, user, account, admin, premium: hasPremium(account, admin) };
});

/** The visitor the page is for. An admin may be seeing the site as someone else (lib/preview.ts). */
export const getViewer = cache(async (): Promise<Viewer> => {
  const v = await getRealViewer();
  if (!v.admin) return v; // the cookie means nothing for anyone else
  const kind = previewKind((await cookies()).get(PREVIEW_COOKIE)?.value);
  return kind ? previewAs(v, kind) : v;
});

export async function signupsOpen(): Promise<boolean> {
  const rows = await accountsSql()<{ open: boolean }[]>`
    SELECT value = 'true'::jsonb AS open FROM app_settings WHERE key = 'signups_open'`;
  return rows[0]?.open ?? false;
}
