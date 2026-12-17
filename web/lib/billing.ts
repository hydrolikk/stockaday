// Stripe events -> changes to app_users (SPEC §5.6). Pure, unit-tested; lib/stripe.ts applies them.
//
// Only the fields we read are typed, so a newer Stripe API version cannot break the build.
// Newer versions moved current_period_end from the subscription onto its items: read either.

export interface StripeEventLike {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

export type AccountChange =
  | {
      kind: "subscription";
      userId: string | null;      // from metadata.user_id, when the subscription carries it
      customerId: string;
      subscriptionId: string;
      status: string;
      currentPeriodEnd: string | null; // ISO timestamp
    }
  | { kind: "checkout"; userId: string; customerId: string; subscriptionId: string | null };

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
/** A Stripe reference: either the id or the expanded object. */
const ref = (v: unknown): string | null =>
  str(v) ?? (v && typeof v === "object" ? str((v as { id?: unknown }).id) : null);

function periodEnd(sub: Record<string, unknown>): string | null {
  let secs = typeof sub.current_period_end === "number" ? sub.current_period_end : null;
  const items = (sub.items as { data?: Record<string, unknown>[] } | undefined)?.data ?? [];
  for (const it of items) {
    if (typeof it.current_period_end === "number") secs = Math.max(secs ?? 0, it.current_period_end);
  }
  return secs == null ? null : new Date(secs * 1000).toISOString();
}

export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
] as const;

/** The change an event makes, or null for events we ignore or cannot place. */
export function accountChange(event: StripeEventLike): AccountChange | null {
  const o = event.data.object;
  if (event.type === "checkout.session.completed") {
    const userId = str(o.client_reference_id);
    const customerId = ref(o.customer);
    if (!userId || !customerId || o.mode !== "subscription") return null;
    return { kind: "checkout", userId, customerId, subscriptionId: ref(o.subscription) };
  }
  if (event.type.startsWith("customer.subscription.")) {
    if (!(HANDLED_EVENTS as readonly string[]).includes(event.type)) return null;
    const customerId = ref(o.customer);
    const subscriptionId = str(o.id);
    const status = str(o.status);
    if (!customerId || !subscriptionId || !status) return null;
    const meta = (o.metadata ?? {}) as Record<string, unknown>;
    return {
      kind: "subscription",
      userId: str(meta.user_id),
      customerId,
      subscriptionId,
      // A deleted subscription arrives with status "canceled"; say so even if it does not.
      status: event.type === "customer.subscription.deleted" ? "canceled" : status,
      currentPeriodEnd: periodEnd(o),
    };
  }
  return null;
}
