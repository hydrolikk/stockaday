import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { maySubscribe, planLabel } from "@/lib/access";
import { sponsorFor } from "@/lib/sponsors";
import { billingConfigured } from "@/lib/stripe";
import { getViewer, signupsOpen } from "@/lib/viewer";
import styles from "../account/account.module.css";
import { startCheckout } from "../account/actions";
import { canonical } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Membership",
  description: "Today's stock is free. Members open every NYSE and Nasdaq stock we follow, the screener, risk scores, a watchlist and the archive.",
  alternates: canonical("/pricing"),
};

// What a membership adds, checked against what the pages give members only (SPEC §5.6).
const PERKS = [
  ["Every company", "The full page of every NYSE and Nasdaq stock we follow, not just today's: chart, filings, news, ratios and analytics."],
  ["Screener", "Filter all of them by size, P/E, price swings, trend, financial strength and insider buying."],
  ["Risk and outlook", "Bankruptcy risk, financial strength, how bad the bad days get, what today's price implies, and professional measures in plain words."],
  ["Watchlist and comparator", "Follow up to 50 stocks, compare 5 side by side, and be told when one reports earnings, has insider trades or moves sharply."],
  ["Search and archive", "Any stock by ticker or name, and every past pick with its return since."],
] as const;
const NO_CARDS = ["No sponsored cards", "Members never see them on stock pages or articles."] as const;

export default async function PricingPage() {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  const price = process.env.PLAN_PRICE_LABEL;
  // Worth saying only once there are cards to be free of (SPEC §5.13).
  const perks = sponsorFor("blog") ? [...PERKS, NO_CARDS] : PERKS;
  const open = await signupsOpen();
  let action: React.ReactNode;
  if (v.premium) {
    action = <p data-testid="already-member">{planLabel(v.account, v.admin) === "Streamer" ? "You have all of this free with the Streamer plan." : "You are a member."} <Link href="/account">Your account</Link></p>;
  } else if (!v.user && !open) {
    // Said before they register: an account is not yet a membership.
    action = (
      <>
        <p className={styles.notice} data-testid="invitation-only">
          <strong>Memberships are invitation-only for now.</strong> Create a free account to join the waiting
          list. It also lets you vote on the stock of the day.
        </p>
        <div className={styles.actions}>
          <Link href="/auth/sign-up?next=/pricing" className={styles.primary}>Join the waiting list</Link>
          <Link href="/auth/sign-in?next=/pricing">I already have an account</Link>
        </div>
      </>
    );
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
        Memberships are invitation-only for now, and you are on the waiting list. Once you are
        approved, a &ldquo;Become a member&rdquo; button shows here and on <Link href="/account">your account page</Link>.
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
          <p className="muted" style={{ margin: 0 }} data-testid="terms-line">
            {!v.premium && !maySubscribe(v.account, open, v.admin) && <strong>By invitation only for now. </strong>}
            Monthly. Cancel any time from your account.
          </p>
          <ul className={styles.features}>
            {perks.map(([title, text]) => <li key={title}><b>{title}.</b> {text}</li>)}
          </ul>
          <p className="muted">The stock of the day stays free for everyone.</p>
          {action}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
