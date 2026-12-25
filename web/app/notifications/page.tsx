import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AchievementBadge } from "@/components/Achievements";
import { PageLink } from "@/components/PageLink";
import { ShowMore } from "@/components/ShowMore";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { formatAgo } from "@/lib/format";
import { DAYS_KEPT, type Mark, type Notice, isNew, switches } from "@/lib/notificationRules";
import { notices } from "@/lib/notifications";
import { getViewer } from "@/lib/viewer";
import { MarkSeen } from "./MarkSeen";
import { NoticeSwitches } from "./NoticeSwitches";
import styles from "./notifications.module.css";

// A player's notifications (SPEC §5.11): what the bell counts, and which kinds they get.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

/** Listed in full; the rest wait behind "Show more". */
const LISTED = 20;

export default async function NotificationsPage() {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  if (!v.user || !v.account) redirect("/auth/sign-in?next=/notifications");
  const inbox = v.account.notifications;
  if (!inbox) notFound(); // until migration 0037 has run
  const list = await notices(v.account, v.premium);
  const row = (n: Notice) => <Row key={n.id} notice={n} fresh={isNew(n, inbox)} />;
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">Notifications</h1>
        <p className="page-intro">The last {DAYS_KEPT} days. <a href="#settings">Choose what you get</a></p>
        {list.length === 0 ? (
          <p className={styles.empty} data-testid="no-notices">
            Nothing yet. When one of your calls is scored, it will be here.
          </p>
        ) : (
          <div className={styles.lists} data-testid="notices">
            <ul className={styles.list}>{list.slice(0, LISTED).map(row)}</ul>
            {list.length > LISTED && (
              <ShowMore count={list.length - LISTED}>
                <ul className={styles.list}>{list.slice(LISTED).map(row)}</ul>
              </ShowMore>
            )}
          </div>
        )}
        {list[0]?.at > inbox.seenAt && <MarkSeen through={list[0].at} />}
        <section className="open-section" id="settings" aria-labelledby="settings-heading" data-testid="notice-settings">
          <h2 id="settings-heading" className="section-title">Choose what you get</h2>
          <NoticeSwitches on={switches(inbox.changed, v.premium)} member={v.premium} />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function Row({ notice: n, fresh }: { notice: Notice; fresh: boolean }) {
  return (
    <li>
      <PageLink href={n.href} className={styles.row} data-new={fresh || undefined} data-testid="notice">
        <span className={styles.mark}><MarkIcon mark={n.mark} /></span>
        <strong>{fresh && <span className="visually-hidden">New: </span>}{n.title}</strong>
        <time className={styles.when} dateTime={new Date(n.at).toISOString()}>{formatAgo(n.at)}</time>
        <span className={styles.detail}>{n.detail}</span>
      </PageLink>
    </li>
  );
}

const PATHS: Record<Exclude<Mark, object>, string> = {
  right: "m5 12.5 4.5 4.5L19 7.5",
  wrong: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  flat: "M6 12h12",
  void: "M6 12h12",
  level: "m6 12 6-6 6 6M6 18l6-6 6 6",
  invite: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 19.5c.4-3.4 2.8-5 6-5s5.6 1.6 6 5M18.5 8v6M15.5 11h6",
  stock: "m4 16 5-5 4 3.5 7-8",
  article: "M6 4h12v16H6zM9 9h6M9 13h6",
};

function MarkIcon({ mark }: { mark: Mark }) {
  if (typeof mark === "object") return <AchievementBadge code={mark.achievement} size={32} />;
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" data-mark={mark}>
      <path d={PATHS[mark]} />
    </svg>
  );
}
