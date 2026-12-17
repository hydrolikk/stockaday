import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { accountChange } from "@/lib/billing";

// Stripe events -> account changes (SPEC §5.6). The payloads are trimmed from Stripe's
// documented shapes; no network.
const sub = (type: string, o: Record<string, unknown>) => ({ id: "evt_1", type, data: { object: o } });

describe("accountChange", () => {
  it("links a completed subscription checkout to the user", () => {
    expect(accountChange(sub("checkout.session.completed", {
      mode: "subscription", client_reference_id: "u1", customer: "cus_1", subscription: "sub_1",
    }))).toEqual({ kind: "checkout", userId: "u1", customerId: "cus_1", subscriptionId: "sub_1" });
  });

  it("ignores one-off payments and checkouts without a user", () => {
    expect(accountChange(sub("checkout.session.completed", { mode: "payment", client_reference_id: "u1", customer: "c" }))).toBeNull();
    expect(accountChange(sub("checkout.session.completed", { mode: "subscription", customer: "c" }))).toBeNull();
  });

  it("reads status and the period end from the items (newer API versions)", () => {
    expect(accountChange(sub("customer.subscription.updated", {
      id: "sub_1", customer: { id: "cus_1" }, status: "past_due", metadata: { user_id: "u1" },
      items: { data: [{ current_period_end: 1767225600 }] },
    }))).toEqual({
      kind: "subscription", userId: "u1", customerId: "cus_1", subscriptionId: "sub_1",
      status: "past_due", currentPeriodEnd: "2026-01-01T00:00:00.000Z",
    });
  });

  it("reads the period end from the subscription itself (older API versions)", () => {
    const c = accountChange(sub("customer.subscription.created", {
      id: "sub_1", customer: "cus_1", status: "active", current_period_end: 1767225600,
    }));
    expect(c).toMatchObject({ userId: null, currentPeriodEnd: "2026-01-01T00:00:00.000Z" });
  });

  it("a deleted subscription is canceled", () => {
    expect(accountChange(sub("customer.subscription.deleted", {
      id: "sub_1", customer: "cus_1", status: "active",
    }))).toMatchObject({ status: "canceled" });
  });

  it("ignores other events", () => {
    expect(accountChange(sub("invoice.paid", { id: "in_1" }))).toBeNull();
    expect(accountChange(sub("customer.subscription.paused", { id: "s", customer: "c", status: "paused" }))).toBeNull();
    expect(accountChange(sub("customer.subscription.updated", { id: "s", status: "active" }))).toBeNull();
  });
});

describe("webhook signatures", () => {
  it("accepts Stripe's signature and refuses a wrong secret (offline)", () => {
    const stripe = new Stripe("sk_test_offline");
    const payload = JSON.stringify(sub("customer.subscription.updated", { id: "sub_1", customer: "c", status: "active" }));
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_right" });
    expect(stripe.webhooks.constructEvent(payload, header, "whsec_right").type).toBe("customer.subscription.updated");
    expect(() => stripe.webhooks.constructEvent(payload, header, "whsec_wrong")).toThrow();
  });
});
