import Link from "next/link";
import { SearchBox } from "./SearchBox";
import styles from "./SiteHeader.module.css";

export function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <Link href="/" className={styles.brand}>Ticker of the Day</Link>
        <nav aria-label="Site" className={styles.nav}>
          <Link href="/past-picks">Past picks</Link>
        </nav>
        <div className={styles.search}><SearchBox /></div>
      </div>
    </header>
  );
}
