import Link from "next/link";
import { isDemo } from "@/lib/demo";
import { getViewer } from "@/lib/viewer";
import { Bell } from "./Bell";
import { HeaderMenu, HeaderSearch } from "./HeaderMenu";
import { type Tab } from "@/lib/tabs";
import { HeaderTabs } from "./HeaderTabs";
import { Logo } from "./LogoMark";
import { PageLink } from "./PageLink";
import { PageLoading } from "./PageLoading";
import { PreviewBar } from "./PreviewBar";
import styles from "./SiteHeader.module.css";
import { StreamerPictures } from "./StreamerPictures";

// The header (SPEC §5.4, §5.6): the logo, then members' search, signed-in non-members' way to
// become one, or visitors' Register and Log in, the bell and the menu; under it, the tab strip. Members get
// the archive (past picks), the screener and their watchlist. With accounts off, everyone is a member and no
// account links show. A streamer's own pictures come with it, on the sides of the page (§5.11),
// and the bar of an admin who is seeing the site as someone else.
export async function SiteHeader() {
  const v = await getViewer();
  const tabs: Tab[] = [
    { href: "/", label: "Today", testId: "today-link" },
    ...(v.accounts ? [{ href: "/leaderboard", label: "Leaderboard", testId: "leaderboard-link" }] : []),
    ...(isDemo() ? [] : [{ href: "/lifestyle", label: "Lifestyle" }]),
    { href: "/market", label: "Market", testId: "market-link" },
    ...(v.premium && !isDemo() ? [{ href: "/screener", label: "Screener", testId: "screener-link" }] : []),
    ...(v.premium && v.user ? [{ href: "/watchlist", label: "Watchlist", testId: "watchlist-link" }] : []),
    ...(isDemo() ? [] : [{ href: "/blog", label: "Blog" }]),
    ...(v.premium ? [{ href: "/past-picks", label: "Archive", testId: "archive-link" }] : []),
  ];
  return (
    <>
      <header className={styles.header}>
        <div className={`container ${styles.bar}`} data-testid="header-row">
          <PageLink href="/" className={styles.brand} aria-label="Stock A Day: today's stock" data-testid="logo">
            <Logo className={styles.logo} markClassName={styles.mark} nameClassName={styles.name} />
          </PageLink>
          {v.premium && <HeaderSearch />}
          <div className={styles.actions} data-testid="header-actions">
            {v.user && !v.premium && (
              <PageLink href="/pricing" className={styles.upgrade} aria-label="Unlock every stock">
                <span className={styles.long}>Unlock every stock</span>
                <span className={styles.short} aria-hidden="true">Unlock</span>
              </PageLink>
            )}
            {v.accounts && !v.user && (
              <span className={styles.auth} data-testid="auth-links">
                <Link href="/auth/sign-up" className={`btn ${styles.signUp}`}>Register</Link>
                <Link href="/auth/sign-in" className={styles.signIn}>Log in</Link>
              </span>
            )}
            {v.account?.notifications && <Bell account={v.account} premium={v.premium} />}
            <HeaderMenu>
              {v.accounts && (v.user ? (
                <PageLink href="/account" data-testid="account-link">Account</PageLink>
              ) : (
                <>
                  <Link href="/auth/sign-in">Log in</Link>
                  <Link href="/auth/sign-up">Register</Link>
                </>
              ))}
              {v.admin && <PageLink href="/admin">Admin</PageLink>}
              {v.accounts && !v.premium && <PageLink href="/pricing">Membership</PageLink>}
              <PageLink href="/about">About</PageLink>
            </HeaderMenu>
          </div>
        </div>
        <HeaderTabs tabs={tabs} />
        {v.blocked && (
          <p className={`container ${styles.blocked}`} role="status" data-testid="blocked-notice">
            {v.blocked.kind === "suspended"
              ? <>Your account is suspended{v.blocked.reason ? `: ${v.blocked.reason}` : "."} You can still read today&rsquo;s free stock.</>
              : <>You were signed out on every device. <Link href="/auth/sign-in">Log in again</Link>.</>}
          </p>
        )}
        <PageLoading />
      </header>
      <StreamerPictures account={v.account} />
      {v.preview && <PreviewBar as={v.preview} />}
    </>
  );
}
