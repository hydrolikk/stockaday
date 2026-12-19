import Link from "next/link";
import { isDemo } from "@/lib/demo";
import { getViewer } from "@/lib/viewer";
import { HeaderFit } from "./HeaderFit";
import { Logo } from "./LogoMark";
import { SearchBox } from "./SearchBox";
import styles from "./SiteHeader.module.css";
import { ThemePicker } from "./ThemePicker";

// The leaderboard link turns into a trophy when the row is short of room (HeaderFit, phones).
function TrophyIcon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 20h8" />
    </svg>
  );
}

// Members get the search and the past picks; signed-in non-members get the way to become one;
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
          {v.premium && <Link href="/past-picks">Past picks</Link>}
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
    </header>
  );
}
