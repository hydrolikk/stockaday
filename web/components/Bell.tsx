import { Suspense } from "react";
import type { Account } from "@/lib/access";
import { notices } from "@/lib/notifications";
import { BellBadge } from "./BellBadge";
import { PageLink } from "./PageLink";
import styles from "./SiteHeader.module.css";

// The header's bell (SPEC §5.4): a link to the notifications, with how many are new. The count
// follows the page, which never waits for it, and the bell does without when it can't be read.
export function Bell({ account, premium }: { account: Account; premium: boolean }) {
  return (
    <PageLink href="/notifications" className={`${styles.iconButton} ${styles.bell}`} data-testid="bell">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 10a6 6 0 0 1 12 0c0 4.5 2 5.5 2 7H4c0-1.5 2-2.5 2-7ZM10 20.5h4" />
      </svg>
      <span className="visually-hidden">Notifications</span>
      <Suspense>
        <Count account={account} premium={premium} />
      </Suspense>
    </PageLink>
  );
}

async function Count({ account, premium }: { account: Account; premium: boolean }) {
  const fresh = await notices(account, premium, true).catch((err: unknown) => {
    console.error("the bell's count failed", err);
    return [];
  });
  return fresh.length ? <BellBadge count={fresh.length} newest={fresh[0].at} /> : null;
}
