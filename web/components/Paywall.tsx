import Link from "next/link";
import { maySubscribe } from "@/lib/access";
import { type Viewer, signupsOpen } from "@/lib/viewer";
import { PageLink } from "./PageLink";
import styles from "./Paywall.module.css";

// What a free visitor sees in place of a members-only page (SPEC §5.6). While memberships are by
// invitation, it says so before anyone registers for one.
export async function Paywall({ viewer, title, children }: {
  viewer: Viewer; title: string; children?: React.ReactNode;
}) {
  const price = process.env.PLAN_PRICE_LABEL;
  const open = maySubscribe(viewer.account, await signupsOpen(), viewer.admin);
  return (
    <section className={`card section ${styles.wall}`} data-testid="paywall">
      <h1 className={styles.title}>{title}</h1>
      {children}
      <p className={styles.text}>
        Members see every stock: the full chart, filings, ratios and analytics, plus the search,
        the screener, a watchlist and every past pick.{open && price ? ` ${price}, cancel any time.` : ""} The stock of the day
        stays free for everyone.
      </p>
      {!open && (
        <p className={styles.text} data-testid="invitation-only">
          <strong>Memberships are invitation-only for now.</strong>{" "}
          {viewer.user ? "You are on the waiting list." : "Create a free account to join the waiting list."}
        </p>
      )}
      <p className={styles.actions}>
        {open || viewer.user
          ? <PageLink href="/pricing" className={styles.primary}>See membership</PageLink>
          : <Link href="/auth/sign-up?next=/pricing" className={styles.primary}>Join the waiting list</Link>}
        {!viewer.user && <Link href="/auth/sign-in">Log in</Link>}
        <PageLink href="/">Today’s free stock</PageLink>
      </p>
    </section>
  );
}
