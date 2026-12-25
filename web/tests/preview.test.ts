import { describe, expect, it } from "vitest";
import { type Account, maySubscribe, planLabel } from "@/lib/access";
import { PREVIEWS, previewAs, previewKind } from "@/lib/preview";
import type { Viewer } from "@/lib/viewer";

const account: Account = {
  userId: "u1", email: "admin@example.com", name: "Ann", approved: true, premiumOverride: true, streamer: false,
  showPictures: true, stripeCustomerId: "cus_real", subscriptionStatus: "past_due", currentPeriodEnd: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z", lastSeenAt: "2026-01-01T00:00:00.000Z", customTitle: "Boss",
  suspendedAt: null, suspendedReason: null, sessionsRevokedAt: null, notifications: null,
};
const admin: Viewer = {
  accounts: true, admin: true, premium: true, account,
  user: { id: "u1", email: "admin@example.com", name: "Ann", emailVerified: true, sessionStart: null },
};
const label = (v: Viewer) => planLabel(v.account, v.admin);

describe("an admin seeing the site as someone else (SPEC §5.6)", () => {
  it("knows its four views and nothing else", () => {
    expect(PREVIEWS.map((p) => previewKind(p.kind))).toEqual(["guest", "free", "member", "streamer"]);
    for (const x of ["", "admin", "Guest", undefined, null, 1]) expect(previewKind(x)).toBeNull();
  });

  it("is never an admin, and says which view it is", () => {
    for (const { kind } of PREVIEWS) expect(previewAs(admin, kind)).toMatchObject({ accounts: true, admin: false, preview: kind });
  });

  it("a guest has no account", () => {
    expect(previewAs(admin, "guest")).toMatchObject({ user: null, account: null, premium: false });
  });

  it("a free account keeps the admin's name, and nothing of their plan", () => {
    const v = previewAs(admin, "free");
    expect(v.user).toBe(admin.user);
    expect(v.account).toMatchObject({ userId: "u1", name: "Ann", customTitle: "Boss", stripeCustomerId: null, currentPeriodEnd: null });
    expect([v.premium, label(v), maySubscribe(v.account, false, v.admin)]).toEqual([false, "Free", false]);
  });

  it("a paying member has a renewal date and a customer that is not the admin's", () => {
    const v = previewAs(admin, "member", new Date("2026-12-24T12:00:00Z"));
    expect(v.account).toMatchObject({ stripeCustomerId: "preview", currentPeriodEnd: "2027-01-23T12:00:00.000Z", streamer: false });
    expect([v.premium, label(v)]).toEqual([true, "Member"]);
  });

  it("a streamer is on the Streamer plan and pays nothing", () => {
    const v = previewAs(admin, "streamer");
    expect(v.account).toMatchObject({ streamer: true, stripeCustomerId: null, showPictures: true });
    expect([v.premium, label(v)]).toEqual([true, "Streamer"]);
  });

  it("leaves the admin's own account as it was", () => {
    expect(account).toMatchObject({ premiumOverride: true, stripeCustomerId: "cus_real" });
  });
});
