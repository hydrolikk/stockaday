import Link from "next/link";
import styles from "./SiteHeader.module.css";

export function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <Link href="/" className={styles.brand}>Ticker of the Day</Link>
        {/* Search arrives in milestone 5. */}
      </div>
    </header>
  );
}
