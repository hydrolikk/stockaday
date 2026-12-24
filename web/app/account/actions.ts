"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { maySubscribe } from "@/lib/access";
import { checkNickname } from "@/lib/nickname";
import { requestOrigin } from "@/lib/origin";
import { TOO_MANY, hit, voteLimit } from "@/lib/rateLimit";
import { emailVerifiedNow } from "@/lib/session";
import { removeStream } from "@/lib/streams";
import { isPlatform } from "@/lib/streamRules";
import { applyEvent, billingConfigured, fakeStripe, stripe } from "@/lib/stripe";
import { getViewer, signupsOpen } from "@/lib/viewer";
import { setNickname } from "@/lib/votes";

// Subscribe and manage billing (SPEC §5.6). Both re-read the viewer: a server action is a
// public endpoint, whatever page showed its button. An admin seeing the site as someone else
// never reaches Stripe.

export async function startCheckout(): Promise<void> {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  if (!v.user || !v.account) redirect("/auth/sign-up?next=/pricing");
  if (v.preview) redirect("/account?checkout=preview");
  if (v.premium) redirect("/account");
  if (!billingConfigured() || !maySubscribe(v.account, await signupsOpen(), v.admin)) {
    redirect("/pricing");
  }
  if (!v.admin && !(await emailVerifiedNow(v.user))) redirect("/account?verify=1");
  if (fakeStripe()) {
    const now = Math.floor(Date.now() / 1000);
    await applyEvent({
      id: `evt_fake_${v.account.userId}_${now}_${Math.random().toString(36).slice(2)}`,
      type: "customer.subscription.created",
      data: { object: {
        id: `sub_fake_${v.account.userId}`, customer: `cus_fake_${v.account.userId}`,
        status: "active", metadata: { user_id: v.account.userId },
        items: { data: [{ current_period_end: now + 30 * 86400 }] },
      } },
    });
    redirect("/account?checkout=success");
  }
  const origin = await requestOrigin();
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    client_reference_id: v.account.userId,
    subscription_data: { metadata: { user_id: v.account.userId } },
    ...(v.account.stripeCustomerId
      ? { customer: v.account.stripeCustomerId }
      : { customer_email: v.account.email }),
    allow_promotion_codes: true,
    success_url: `${origin}/account?checkout=success`,
    cancel_url: `${origin}/pricing`,
  });
  if (!session.url) throw new Error("Stripe returned no checkout URL");
  redirect(session.url);
}

export async function openBillingPortal(): Promise<void> {
  const v = await getViewer();
  if (v.preview) redirect("/account?checkout=preview");
  const customer = v.account?.stripeCustomerId;
  if (!customer) redirect("/account");
  if (fakeStripe()) {
    // The fake portal does one thing: cancel at once, so the e2e tests can end a subscription.
    await applyEvent({
      id: `evt_fake_cancel_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      type: "customer.subscription.deleted",
      data: { object: {
        id: `sub_fake_${v.account!.userId}`, customer, status: "canceled",
        metadata: { user_id: v.account!.userId },
      } },
    });
    redirect("/account");
  }
  const session = await stripe().billingPortal.sessions.create({
    customer, return_url: `${await requestOrigin()}/account`,
  });
  redirect(session.url);
}

// The leaderboard name (SPEC §5.11). Empty goes back to the default "Player <n>".
export type NicknameReply = { ok: boolean; message: string; value: string };

export async function saveNickname(_prev: NicknameReply, form: FormData): Promise<NicknameReply> {
  const raw = String(form.get("nickname") ?? "").slice(0, 100);
  const v = await getViewer();
  if (!v.accounts || !v.user) return { ok: false, message: "Log in first.", value: raw };
  const verdict = await hit(voteLimit(), await headers());
  if (!verdict.ok) return { ok: false, message: TOO_MANY, value: raw };
  if (!raw.trim()) {
    await setNickname(v.user.id, null);
    revalidatePath("/leaderboard");
    return { ok: true, message: "Saved. You show as your player number.", value: "" };
  }
  const check = checkNickname(raw);
  if (!check.ok) return { ok: false, message: check.error, value: raw };
  if (!(await setNickname(v.user.id, check.value))) {
    return { ok: false, message: "Another player has that name. Pick another.", value: raw };
  }
  revalidatePath("/leaderboard");
  return { ok: true, message: "Saved.", value: check.value };
}

/** Unlinks the player's Twitch or Kick channel (SPEC §5.11). */
export async function disconnectStream(form: FormData): Promise<void> {
  const v = await getViewer();
  if (!v.account) redirect("/auth/sign-in?next=/account");
  const platform = form.get("platform");
  if (!isPlatform(platform)) redirect("/account#streaming");
  await removeStream(v.account.userId, platform);
  revalidatePath("/leaderboard");
  redirect("/account?stream=unlinked#streaming");
}
