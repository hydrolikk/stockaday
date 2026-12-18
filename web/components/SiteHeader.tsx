import Link from "next/link";
import { isDemo } from "@/lib/demo";
import { getViewer } from "@/lib/viewer";
import { Logo } from "./LogoMark";
import { SearchBox } from "./SearchBox";
import styles from "./SiteHeader.module.css";
import { ThemePicker } from "./ThemePicker";

// Members get the search and the past picks; signed-in non-members get the way to become one;
// visitors get Sign in and Sign up side by side (SPEC §5.6). With accounts off, everyone is a
// member and no account links show.
export async function SiteHeader() {
  const v = await getViewer();
  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <Link href="/" className={styles.brand} aria-label="Stock A Day: today's stock" data-testid="logo">
          <Logo className={styles.logo} markClassName={styles.mark} />
        </Link>
        <nav aria-label="Site" className={styles.nav}>
          {v.premium && <Link href="/past-picks">Past picks</Link>}
          {v.user && !v.premium && (
            <Link href="/pricing" className={styles.upgrade}>Unlock every stock</Link>
          )}
          {!isDemo() && <Link href="/blog">Blog</Link>}
          {!isDemo() && <Link href="/lifestyle">Lifestyle</Link>}
          {v.admin && <Link href="/admin">Admin</Link>}
          {v.accounts && (v.user ? (
            <Link href="/account" data-testid="account-link">Account</Link>
          ) : (
            <span className={styles.auth} data-testid="auth-links">
              <Link href="/auth/sign-in">Sign in</Link>
              <Link href="/auth/sign-up" className={styles.signUp}>Sign up</Link>
            </span>
          ))}
          <ThemePicker />
        </nav>
        {v.premium && <div className={styles.search}><SearchBox /></div>}
      </div>
    </header>
  );
}
