import Link from "next/link";
import { isDemo } from "@/lib/demo";
import { getViewer } from "@/lib/viewer";
import { HeaderFit } from "./HeaderFit";
import { Logo } from "./LogoMark";
import { SearchBox } from "./SearchBox";
import styles from "./SiteHeader.module.css";
import { ThemePicker } from "./ThemePicker";

// The past picks, watchlist and leaderboard links turn into icons when the row is short of room
// (HeaderFit, phones).
function TrophyIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 20h8" />
    </svg>
  );
}

function CalendarIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M8 3v4M16 3v4" />
    </svg>
  );
}

function ChartIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4v16h16" />
      <path d="M7 15l4-4 3 3 5-6" />
    </svg>
  );
}

function StarIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" />
    </svg>
  );
}

// Members get the search, the past picks and their watchlist; signed-in non-members get the way to become one;
// visitors get Register and Log in side by side, Register first (SPEC §5.6). With accounts off, everyone is a
// member and no account links show.
export async function SiteHeader() {
  const v = await getViewer();
  return (
    <header className={styles.header}>
      <HeaderFit className={`container ${styles.inner}`}>
        <Link href="/" className={styles.brand} aria-label="Stock A Day: today's stock" data-testid="logo">
          <Logo className={styles.logo} markClassName={styles.mark} nameClassName={styles.name} />
        </Link>
        <nav aria-label="Site" className={styles.nav}>
          {v.premium && (
            <Link href="/past-picks" aria-label="Past picks" className={styles.board}>
              <span className={styles.boardText}>Past picks</span>
              <CalendarIcon className={styles.boardIcon} />
            </Link>
          )}
          {v.premium && v.user && (
            <Link href="/watchlist" aria-label="Watchlist" className={styles.board} data-testid="watchlist-link">
              <span className={styles.boardText}>Watchlist</span>
              <StarIcon className={styles.boardIcon} />
            </Link>
          )}
          {v.user && !v.premium && (
            <Link href="/pricing" className={styles.upgrade} aria-label="Unlock every stock">
              <span className={styles.long}>Unlock every stock</span>
              <span className={styles.short} aria-hidden="true">Unlock all</span>
            </Link>
          )}
          {v.accounts && (
            <Link href="/leaderboard" aria-label="Leaderboard" className={styles.board} data-testid="leaderboard-link">
              <span className={styles.boardText}>Leaderboard</span>
              <TrophyIcon className={styles.boardIcon} />
            </Link>
          )}
          <Link href="/market" aria-label="Market" className={`${styles.board} ${styles.market}`} data-testid="market-link">
            <span className={styles.boardText}>Market</span>
            <ChartIcon className={styles.boardIcon} />
          </Link>
          {!isDemo() && <Link href="/blog">Blog</Link>}
          {!isDemo() && <Link href="/lifestyle">Lifestyle</Link>}
          {v.admin && <Link href="/admin">Admin</Link>}
          {v.accounts && (v.user ? (
            <Link href="/account" data-testid="account-link">Account</Link>
          ) : (
            <span className={styles.auth} data-testid="auth-links">
              <Link href="/auth/sign-up" className={styles.signUp}>Register</Link>
              <Link href="/auth/sign-in">Log in</Link>
            </span>
          ))}
          <ThemePicker />
        </nav>
        {v.premium && <div className={styles.search}><SearchBox /></div>}
      </HeaderFit>
      {v.blocked && (
        <p className={`container ${styles.blocked}`} role="status" data-testid="blocked-notice">
          {v.blocked.kind === "suspended"
            ? <>Your account is suspended{v.blocked.reason ? `: ${v.blocked.reason}` : "."} You can still read today&rsquo;s free stock.</>
            : <>You were signed out on every device. <Link href="/auth/sign-in">Log in again</Link>.</>}
        </p>
      )}
    </header>
  );
}
