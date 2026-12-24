import { describe, expect, it } from "vitest";
import { canBeStreamer, canViewStock, hasPremium, isAdmin, isAdminEmail, isPaying, maySubscribe, planLabel } from "@/lib/access";
import { signValue, verifyValue } from "@/lib/auth";

const acct = (o: { subscriptionStatus?: string | null; premiumOverride?: boolean; streamer?: boolean; approved?: boolean } = {}) => ({
  subscriptionStatus: o.subscriptionStatus ?? null, premiumOverride: o.premiumOverride ?? false,
  streamer: o.streamer ?? false,
  approved: o.approved ?? false,
});

describe("access (SPEC §5.6)", () => {
  it("admins come from a comma-separated list, case-insensitive", () => {
    expect(isAdminEmail("Me@Example.com", " other@x.io , me@example.com")).toBe(true);
    expect(isAdminEmail("me@example.com", "")).toBe(false);
    expect(isAdminEmail("me@example.com", undefined)).toBe(false);
    expect(isAdminEmail(null, "me@example.com")).toBe(false);
    expect(isAdminEmail("e@example.com", "me@example.com")).toBe(false);
  });

  it("a listed address has admin rights only once its owner has confirmed it", () => {
    const user = (email: string, emailVerified: boolean) => ({ email, emailVerified });
    expect(isAdmin(user("me@example.com", true), "me@example.com")).toBe(true);
    expect(isAdmin(user("me@example.com", false), "me@example.com")).toBe(false);
    expect(isAdmin(user("else@example.com", true), "me@example.com")).toBe(false);
    expect(isAdmin(null, "me@example.com")).toBe(false);
  });

  it("active, trialing and past_due subscriptions pay; the rest do not", () => {
    for (const s of ["active", "trialing", "past_due"]) expect(isPaying(acct({ subscriptionStatus: s }))).toBe(true);
    for (const s of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused", null]) {
      expect(isPaying(acct({ subscriptionStatus: s }))).toBe(false);
    }
    expect(isPaying(null)).toBe(false);
  });

  it("premium: paying, free access, streamer, or admin", () => {
    expect(hasPremium(null, false)).toBe(false);
    expect(hasPremium(null, true)).toBe(true);
    expect(hasPremium(acct({ premiumOverride: true }), false)).toBe(true);
    expect(hasPremium(acct({ streamer: true }), false)).toBe(true);
    expect(hasPremium(acct({ subscriptionStatus: "active" }), false)).toBe(true);
    expect(hasPremium(acct({ subscriptionStatus: "canceled" }), false)).toBe(false);
  });

  it("names the plan", () => {
    expect(planLabel(acct(), true)).toBe("Admin");
    expect(planLabel(acct({ premiumOverride: true, subscriptionStatus: "active" }), false)).toBe("Member (free access)");
    expect(planLabel(acct({ subscriptionStatus: "active" }), false)).toBe("Member");
    expect(planLabel(acct({ subscriptionStatus: "past_due" }), false)).toBe("Member (payment due)");
    expect(planLabel(acct({ subscriptionStatus: "canceled" }), false)).toBe("Free (subscription ended)");
    expect(planLabel(null, false)).toBe("Free");
    expect(planLabel(acct({ streamer: true }), false)).toBe("Streamer");
    expect(planLabel(acct({ streamer: true, subscriptionStatus: "canceled" }), false)).toBe("Streamer");
    expect(planLabel(acct({ streamer: true, subscriptionStatus: "active" }), false)).toBe("Member");
    expect(planLabel(acct({ streamer: true }), true)).toBe("Admin");
  });

  it("only a free account with a linked channel can become a streamer", () => {
    expect(canBeStreamer(acct(), 1, false)).toBe(true);
    expect(canBeStreamer(acct({ subscriptionStatus: "canceled" }), 2, false)).toBe(true);
    expect(canBeStreamer(acct(), 0, false)).toBe(false);
    expect(canBeStreamer(acct({ subscriptionStatus: "active" }), 1, false)).toBe(false);
    expect(canBeStreamer(acct(), 1, true)).toBe(false);
  });

  it("free visitors see only today's pick", () => {
    expect(canViewStock(false, 7, 7)).toBe(true);
    expect(canViewStock(false, 8, 7)).toBe(false);
    expect(canViewStock(false, 8, null)).toBe(false);
    expect(canViewStock(true, 8, null)).toBe(true);
  });

  it("subscribing needs approval until sign-ups open", () => {
    expect(maySubscribe(acct(), false, false)).toBe(false);
    expect(maySubscribe(acct({ approved: true }), false, false)).toBe(true);
    expect(maySubscribe(acct(), true, false)).toBe(true);
    expect(maySubscribe(null, false, true)).toBe(true);
  });
});

describe("signed values (the e2e fake sign-in cookie)", () => {
  it("round-trips and refuses tampering or another secret", async () => {
    const t = await signValue("secret-a", "me@example.com");
    expect(await verifyValue(t, "secret-a")).toBe("me@example.com");
    expect(await verifyValue(t, "secret-b")).toBeNull();
    expect(await verifyValue(t.replace("me%40", "you%40"), "secret-a")).toBeNull();
    expect(await verifyValue("nodot", "secret-a")).toBeNull();
    expect(await verifyValue(undefined, "secret-a")).toBeNull();
    expect(await verifyValue(t, "")).toBeNull();
  });
});
