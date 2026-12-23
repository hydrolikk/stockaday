import type { ReactNode } from "react";
import { companyName } from "@/lib/names";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import type { KeyStats } from "@/lib/stocks";
import type { Stock } from "@/lib/stocks";
import styles from "./StockHeader.module.css";

export function StockHeader({ stock, stats, action }: {
  stock: Stock; stats: KeyStats; action?: ReactNode;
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
    </section>
  );
}
