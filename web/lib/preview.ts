import type { Account } from "./access";
import type { Viewer } from "./viewer";

// An admin seeing the site as someone else does (SPEC §5.6). Pure, unit-tested.
//
// The choice sits in a cookie that counts only for a signed-in admin (lib/viewer.ts), and an admin
// already has every plan's access, so a made-up cookie never opens anything.

export const PREVIEW_COOKIE = "sad_view_as";

export const PREVIEWS = [
  { kind: "guest", label: "Guest", hint: "Not signed in" },
  { kind: "free", label: "Free account", hint: "Just registered" },
  { kind: "member", label: "Paying member", hint: "With a subscription" },
  { kind: "streamer", label: "Streamer", hint: "Free Streamer plan" },
] as const;

export type Preview = (typeof PREVIEWS)[number]["kind"];

export function previewKind(value: unknown): Preview | null {
  return PREVIEWS.find((p) => p.kind === value)?.kind ?? null;
}

/** The admin's own account with nothing of a plan: what someone has right after registering. */
const NO_PLAN: Partial<Account> = {
  approved: false, premiumOverride: false, streamer: false, stripeCustomerId: null,
  subscriptionStatus: null, currentPeriodEnd: null,
};

/**
 * What the pages are told instead of "an admin": a visitor, or the admin's own account (their name,
 * votes and level) on another plan. Never an admin, so no page can tell the difference; the admin
 * pages ask getRealViewer.
 */
export function previewAs(v: Viewer, kind: Preview, now = new Date()): Viewer {
  if (kind === "guest" || !v.account) {
    return { accounts: true, user: null, account: null, admin: false, premium: false, preview: kind };
  }
  const plan: Record<Exclude<Preview, "guest">, Partial<Account>> = {
    free: {},
    member: {
      approved: true, subscriptionStatus: "active", stripeCustomerId: "preview",
      currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
    },
    streamer: { streamer: true },
  };
  return {
    accounts: true, user: v.user, account: { ...v.account, ...NO_PLAN, ...plan[kind] },
    admin: false, premium: kind !== "free", preview: kind,
  };
}
