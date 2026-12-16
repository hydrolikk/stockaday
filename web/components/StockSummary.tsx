import { formatDate } from "@/lib/format";
import type { StockSummary as Summary } from "@/lib/stocks";
import styles from "./StockSummary.module.css";

// What the company does and what has moved the stock lately, written by Claude from the annual
// report, recent filings, headlines and prices (SPEC §6.5). Labelled as AI-written.
export function StockSummary({ summary }: { summary: Summary }) {
  return (
    <section className="card section" aria-labelledby="summary-title" data-testid="stock-summary">
      <h2 id="summary-title" className="section-title">At a glance</h2>
      <p className={styles.text} data-testid="summary-business">{summary.business}</p>
      <h3 className={styles.subtitle}>Lately</h3>
      <p className={styles.text} data-testid="summary-recent">{summary.recent}</p>
      <p className={styles.note} data-testid="summary-note">
        Written by AI (Claude) on {formatDate(summary.writtenOn)} from the company&apos;s annual
        report, recent SEC filings and news headlines, with prices to{" "}
        {formatDate(summary.asOf)}. It may contain mistakes and is not investment advice.
      </p>
    </section>
  );
}
