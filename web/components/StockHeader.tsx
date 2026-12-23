import type { ReactNode } from "react";
import { isDemo } from "@/lib/demo";
import { companyName } from "@/lib/names";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import type { KeyStats } from "@/lib/stocks";
import type { Stock } from "@/lib/stocks";
import styles from "./StockHeader.module.css";

/** `intro` is one AI-written line on what the company does, linked to the full summary. */
export function StockHeader({ stock, stats, action, intro }: {
  stock: Stock; stats: KeyStats; action?: ReactNode; intro?: string | null;
}) {
  const change = stats.change1d;
  return (
    <section className={styles.header} aria-labelledby="stock-title">
      {!stock.isActive && stock.delistedOn && (
        <p className={styles.banner} role="note">
          Delisted on {formatDate(stock.delistedOn)}. Its history is kept for reference.
        </p>
      )}
      <div className={styles.row}>
        <div>
          <h1 id="stock-title" className={`page-title ${styles.title}`}>
            {companyName(stock.securityName)}
          </h1>
          <p className={styles.meta}>
            <span className={styles.ticker}>{stock.ticker}</span>
            <span aria-hidden="true"> · </span>{stock.exchange}
            {stock.sector && (<><span aria-hidden="true"> · </span>{stock.sector}</>)}
          </p>
          {action}
        </div>
        <div className={styles.price}>
          <div className={`num ${styles.close}`} data-testid="last-close">
            {formatPrice(stats.lastClose)}
          </div>
          <div className={`num ${styles.change}`}>
            {formatPercent(change)} <span className="muted">1 day</span>
          </div>
          {stats.asOf && (
            <div className={styles.asOf}>Close of {formatDate(stats.asOf)}</div>
          )}
        </div>
      </div>
      {intro && (
        <p className={styles.intro} data-testid="company-intro">
          {intro}{" "}
          <span className={styles.nowrap}>
            <a href="#at-a-glance">Read more<span className="visually-hidden"> about the company</span></a>
            <span className={styles.ai}>{isDemo() ? "Demo text" : "AI-written"}</span>
          </span>
        </p>
      )}
    </section>
  );
}
