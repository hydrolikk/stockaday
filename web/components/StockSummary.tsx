import { isDemo } from "@/lib/demo";
import { formatDate } from "@/lib/format";
import type { StockSummary as Summary } from "@/lib/stocks";
import styles from "./StockSummary.module.css";

// What the company does and what has moved the stock lately, written by Claude from the annual
// report, recent filings, headlines and prices (SPEC §6.5). Labelled as AI-written.
// `recent` holds one point per line; summaries written before the points format are one line.
export function StockSummary({ summary }: { summary: Summary }) {
  const points = summary.recent.split("\n").map((p) => p.trim()).filter(Boolean);
  return (
    <section id="at-a-glance" className="open-section" aria-labelledby="summary-title" data-testid="stock-summary">
      <h2 id="summary-title" className="section-title">At a glance</h2>
      <div className={styles.columns}>
        <div>
          <h3 className={styles.subtitle}>What it does</h3>
          <p className={styles.text} data-testid="summary-business">{summary.business}</p>
        </div>
        <div>
          <h3 className={styles.subtitle}>Lately</h3>
          <ul className={styles.points} data-testid="summary-recent">
            {points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      </div>
      <p className={styles.note} data-testid="summary-note">
        {isDemo()
          ? <>Demo text, filled in from the simulated figures on {formatDate(summary.writtenOn)}
              . On the real site, Claude writes this from the annual report, SEC filings and
              headlines.</>
          : <>Written by AI (Claude) on {formatDate(summary.writtenOn)} from the annual report, SEC
              filings and headlines, with prices to {formatDate(summary.asOf)}. May contain
              mistakes; not investment advice.</>}
      </p>
    </section>
  );
}
