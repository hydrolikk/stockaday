import Link from "next/link";
import type { Viewer } from "@/lib/viewer";
import { PageLink } from "./PageLink";
import styles from "./Paywall.module.css";

// What a free visitor sees in place of a members-only page (SPEC §5.6).
export function Paywall({ viewer, title, children }: {
  viewer: Viewer; title: string; children?: React.ReactNode;
}) {
  const price = process.env.PLAN_PRICE_LABEL;
  return (
    <section className={`card section ${styles.wall}`} data-testid="paywall">
      <h1 className={styles.title}>{title}</h1>
      {children}
      <p className={styles.text}>
        Members see every stock: the full chart, filings, ratios and analytics, plus the search,
        the screener, a watchlist and every past pick.{price ? ` ${price}, cancel any time.` : ""} The stock of the day
        stays free for everyone.
      </p>
      <p className={styles.actions}>
        <PageLink href="/pricing" className={styles.primary}>See membership</PageLink>
        {!viewer.user && <Link href="/auth/sign-in">Log in</Link>}
        <PageLink href="/">Today’s free stock</PageLink>
      </p>
    </section>
  );
}
