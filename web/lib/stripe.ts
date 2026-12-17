import "server-only";
import type postgres from "postgres";
import Stripe from "stripe";
import { PAYING_STATUSES } from "./access";
import { type AccountChange, type StripeEventLike, accountChange } from "./billing";
import { accountsSql } from "./accountsDb";

// Stripe Checkout, the customer portal and the webhook (SPEC §5.6). The e2e tests run with
// STRIPE_FAKE=1, which never calls Stripe and is refused on Vercel.
export function fakeStripe(): boolean {
  return process.env.STRIPE_FAKE === "1" && !process.env.VERCEL;
}

export function billingConfigured(): boolean {
  return fakeStripe() || !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID);
}

let client: Stripe | undefined;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set (see .env.example)");
  client ??= new Stripe(key);
  return client;
}

/** Applies one event once: stripe_events remembers every event id we have handled. */
export async function applyEvent(event: StripeEventLike): Promise<"applied" | "duplicate" | "ignored"> {
  const change = accountChange(event);
  return accountsSql().begin(async (sql) => {
    const fresh = await sql`
      INSERT INTO stripe_events (event_id, type) VALUES (${event.id}, ${event.type})
      ON CONFLICT DO NOTHING RETURNING event_id`;
    if (!fresh.length) return "duplicate" as const;
    if (!change) return "ignored" as const;
    await applyChange(sql, change);
    return "applied" as const;
  });
}

// A subscription event for an older subscription never ends access a newer one gives.
async function applyChange(sql: postgres.TransactionSql, c: AccountChange) {
  if (c.kind === "checkout") {
    await sql`
      UPDATE app_users SET stripe_customer_id = ${c.customerId},
        subscription_id = coalesce(${c.subscriptionId}, subscription_id), updated_at = now()
      WHERE user_id = ${c.userId}`;
    return;
  }
  const paying = [...PAYING_STATUSES];
  await sql`
    UPDATE app_users SET stripe_customer_id = ${c.customerId}, subscription_id = ${c.subscriptionId},
      subscription_status = ${c.status}, current_period_end = ${c.currentPeriodEnd}, updated_at = now()
    WHERE (user_id = ${c.userId ?? ""} OR (${c.userId === null} AND stripe_customer_id = ${c.customerId}))
      AND (subscription_id IS NULL OR subscription_id = ${c.subscriptionId}
        OR coalesce(subscription_status, '') <> ALL(${paying}) OR ${c.status} = ANY(${paying}))`;
}
