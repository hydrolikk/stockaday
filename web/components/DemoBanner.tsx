import Link from "next/link";
import styles from "./DemoBanner.module.css";

// Shown on every page of the public demo (SPEC §5.5).
export function DemoBanner() {
  return (
    <div className={styles.banner} role="note" data-testid="demo-banner">
      <div className="container">
        <strong>Demo.</strong> The companies, prices, filings and summaries on this site are
        simulated: none of it is real market data. <Link href="/about#demo">About this demo</Link>
      </div>
    </div>
  );
}
