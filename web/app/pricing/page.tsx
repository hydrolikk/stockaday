import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { maySubscribe, planLabel } from "@/lib/access";
import { billingConfigured } from "@/lib/stripe";
import { getViewer, signupsOpen } from "@/lib/viewer";
import styles from "../account/account.module.css";
import { startCheckout } from "../account/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membership" };

export default async function PricingPage() {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  const price = process.env.PLAN_PRICE_LABEL;
  const open = await signupsOpen();
  let action: React.ReactNode;
  if (v.premium) {
    action = <p data-testid="already-member">{planLabel(v.account, v.admin) === "Streamer" ? "You have all of this free with the Streamer plan." : "You are a member."} <Link href="/account">Your account</Link></p>;
  } else if (!v.user) {
    action = (
      <div className={styles.actions}>
        <Link href="/auth/sign-up?next=/pricing" className={styles.primary}>Create an account</Link>
        <Link href="/auth/sign-in?next=/pricing">I already have one</Link>
      </div>
    );
  } else if (!billingConfigured()) {
    action = <p className="muted">Memberships open soon.</p>;
  } else if (!maySubscribe(v.account, open, v.admin)) {
    action = (
      <p className={styles.notice} data-testid="waitlist">
        Memberships are invitation-only for now. You are on the list, and we will email you when
        your account is approved.
      </p>
    );
  } else {
    action = (
      <form action={startCheckout} className={styles.actions}>
        <button type="submit" className={styles.primary}>Become a member</button>
      </form>
    );
  }
  return (
    <>
      <SiteHeader />
      <main className="container">
        <section className={styles.page}>
          <h1 className="page-title">Membership</h1>
          {price && <p className={styles.price} data-testid="price">{price}</p>}
          <p className="muted" style={{ margin: 0 }}>Monthly. Cancel any time from your account.</p>
          <ul className={styles.features}>
            <li>Every NYSE and Nasdaq company page: chart, filings, news, ratios and analytics</li>
            <li>Search the whole universe by ticker or name</li>
            <li>Every past pick and how it has done since</li>
          </ul>
          <p className="muted">The stock of the day stays free for everyone.</p>
          {action}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
