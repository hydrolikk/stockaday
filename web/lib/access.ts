// Who may see what (SPEC §5.6). Pure, unit-tested.
//
// Free visitors (signed in or not) see the stock of the day: the home page and that stock's
// page, plus the about and pricing pages. Members (a paying subscription, free access or the
// Streamer plan given by an admin, or an admin) see every stock, the search and the past picks.

import type { Inbox } from "./notificationRules";

export interface Account {
  userId: string;
  email: string;
  name: string | null;
  approved: boolean;
  premiumOverride: boolean;
  /** The Streamer plan: a member's access without paying, while a Twitch or Kick channel is linked. */
  streamer: boolean;
  /** A streamer's switch for the pictures on the sides of their pages. */
  showPictures: boolean;
  stripeCustomerId: string | null;
  subscriptionStatus: string | null;
  currentPeriodEnd: string | null;
  createdAt: string;
  lastSeenAt: string;
  customTitle: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  sessionsRevokedAt: string | null;
  /** Null until migration 0037 has run. */
  notifications: Inbox | null;
}

/**
 * Why a signed-in user counts as signed out (SPEC §5.6): their account is suspended, or an admin
 * signed them out everywhere after this session began. Admins (ADMIN_EMAILS) are never blocked.
 */
export function sessionBlock(
  a: Pick<Account, "suspendedAt" | "sessionsRevokedAt"> | null, sessionStart: string | null, admin: boolean,
): "suspended" | "signed-out" | null {
  if (!a || admin) return null;
  if (a.suspendedAt) return "suspended";
  if (a.sessionsRevokedAt && (!sessionStart || sessionStart < a.sessionsRevokedAt)) return "signed-out";
  return null;
}

/** Stripe subscription statuses that keep access: past_due while Stripe retries the card. */
export const PAYING_STATUSES = new Set(["active", "trialing", "past_due"]);

/** Whether an address is on the ADMIN_EMAILS list. Not enough for admin rights: see isAdmin. */
export function isAdminEmail(email: string | null | undefined, list: string | undefined): boolean {
  if (!email || !list) return false;
  const admins = list.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return admins.includes(email.toLowerCase());
}

/**
 * Admin rights: an address on the list that its owner has confirmed. Without that, anyone could
 * register a listed address that has no account yet and be an admin.
 */
export function isAdmin(user: { email: string; emailVerified: boolean } | null, list: string | undefined): boolean {
  return !!user?.emailVerified && isAdminEmail(user.email, list);
}

export function isPaying(a: Pick<Account, "subscriptionStatus"> | null): boolean {
  return !!a?.subscriptionStatus && PAYING_STATUSES.has(a.subscriptionStatus);
}

type Plan = Pick<Account, "subscriptionStatus" | "premiumOverride" | "streamer">;

export function hasPremium(a: Plan | null, admin: boolean): boolean {
  return admin || !!a?.premiumOverride || !!a?.streamer || isPaying(a);
}

/** Whether an admin may switch the account to the Streamer plan: a linked channel, and not paying. */
export function canBeStreamer(a: Pick<Account, "subscriptionStatus">, channels: number, admin: boolean): boolean {
  return !admin && channels > 0 && !isPaying(a);
}

/** The plan as the account page and the admin dashboard name it. */
export function planLabel(a: Plan | null, admin: boolean): string {
  if (admin) return "Admin";
  if (a?.streamer && !isPaying(a)) return "Streamer";
  if (a?.premiumOverride) return "Member (free access)";
  switch (a?.subscriptionStatus) {
    case "active": return "Member";
    case "trialing": return "Member (trial)";
    case "past_due": return "Member (payment due)";
    case "canceled": return "Free (subscription ended)";
    case "unpaid": case "incomplete_expired": return "Free (payment failed)";
    default: return "Free";
  }
}

/** Free visitors see one stock: today's pick (compared by security id). */
export function canViewStock(premium: boolean, stockId: number, todaysStockId: number | null): boolean {
  return premium || (todaysStockId != null && stockId === todaysStockId);
}

/** May start a subscription: approved during the closed beta, or anyone once sign-ups open. */
export function maySubscribe(a: Pick<Account, "approved"> | null, signupsOpen: boolean, admin: boolean): boolean {
  return admin || signupsOpen || !!a?.approved;
}
