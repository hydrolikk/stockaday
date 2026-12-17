import { type NextRequest, NextResponse } from "next/server";
import { applyEvent, stripe } from "@/lib/stripe";

// POST /api/stripe/webhook: Stripe tells us about checkouts and subscriptions (SPEC §5.6).
// The signature is the only authentication; the password gate lets this path through.
export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!secret || !signature) return NextResponse.json({ error: "Not configured." }, { status: 400 });
  const body = await request.text();
  let event;
  try {
    event = stripe().webhooks.constructEvent(body, signature, secret);
  } catch {
    return NextResponse.json({ error: "Bad signature." }, { status: 400 });
  }
  const result = await applyEvent(event as unknown as Parameters<typeof applyEvent>[0]);
  return NextResponse.json({ received: true, result });
}
