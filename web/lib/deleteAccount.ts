import "server-only";
import { cookies } from "next/headers";
import { accountsSql } from "./accountsDb";
import { selfRemoval } from "./deletionRules";
import { neonAuth } from "./neonAuth";
import { FAKE_COOKIE, fakeAuth } from "./session";
import { fakeStripe, stripe } from "./stripe";

// Deleting an account for good (SPEC §5.6), whether its owner asks (/account) or an admin does.

export interface Closing {
  userId: string;
  email: string;
  subscriptionId: string | null;
  subscriptionStatus: string | null;
}

export interface Refusal {
  by: "stripe" | "sign-in";
  /** The subscription was already cancelled when the sign-in could not be removed. */
  cancelled: boolean;
  why: string;
}

class Refused extends Error {}

/**
 * Cancels the Stripe subscription, removes the sign-in, and deletes the user row, which takes the
 * votes, XP, boards, watchlist, channels and pictures with it, and the invitation sent to its email.
 * If Stripe or Neon Auth refuses, nothing is deleted here (the subscription stays cancelled if only
 * Neon Auth refused). Returns who refused, or null once all is gone.
 */
export async function closeAccount(a: Closing, removeSignIn: () => Promise<string | null>): Promise<Refusal | null> {
  const status = a.subscriptionStatus;
  let cancelled = false;
  if (a.subscriptionId && status && status !== "canceled" && status !== "incomplete_expired" && !fakeStripe()) {
    try {
      await stripe().subscriptions.cancel(a.subscriptionId);
      cancelled = true;
    } catch (err) {
      const { code, message } = err as { code?: string; message: string };
      if (code !== "resource_missing") return { by: "stripe", cancelled, why: message };
    }
  }
  try {
    // The sign-in goes last and inside the transaction, so a refusal brings the rows back.
    await accountsSql().begin(async (tx) => {
      await tx`DELETE FROM app_users WHERE user_id = ${a.userId}`;
      await tx`DELETE FROM invites WHERE lower(email) = lower(${a.email})`;
      const why = await removeSignIn();
      if (why) throw new Refused(why);
    });
  } catch (err) {
    if (err instanceof Refused) return { by: "sign-in", cancelled, why: err.message };
    throw err;
  }
  return null;
}

/** Removes the visitor's own sign-in at Neon Auth, with its cookies. Returns why not, or null. */
export async function removeOwnSignIn(): Promise<string | null> {
  if (fakeAuth()) {
    (await cookies()).delete(FAKE_COOKIE);
    return null;
  }
  try {
    return selfRemoval(await neonAuth().deleteUser());
  } catch (err) {
    return `Neon Auth could not be reached: ${(err as Error).message}`;
  }
}
