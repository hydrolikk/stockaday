import Link from "next/link";
import { formatCompact, formatDate, formatPrice, formatShares } from "@/lib/format";
import {
  type InsiderTrade, filingIndexUrl, insiderSentence, ownerName, summarize, tradeValue,
} from "@/lib/insiders";
import styles from "./InsiderTrades.module.css";
import { ShowMore } from "./ShowMore";

const FIRST = 8;

/**
 * Insider trades (SPEC §6.8): what the company's officers, directors and 10% owners bought and
 * sold on the open market over the last 12 months, from their Form 4 reports to the SEC.
 */
export function InsiderTrades({ trades, cik, foreign }: {
  trades: InsiderTrade[]; cik: number | null; foreign: boolean;
}) {
  return (
    <section id="insiders" className="open-section" aria-labelledby="insiders-title" data-testid="insiders">
      <h2 id="insiders-title" className="section-title">Insider trades</h2>
      {cik == null || (foreign && trades.length === 0) ? (
        <p className="muted" style={{ margin: 0 }} data-testid="insiders-none">
          {cik == null
            ? "No SEC filer is linked to this stock, so there are no insider reports to show."
            : "This company files as a foreign issuer, so its insiders do not report their trades on Form 4."}
        </p>
      ) : (
        <>
          <p className={styles.lead} data-testid="insiders-sentence">
            {insiderSentence(summarize(trades))}
          </p>
          {trades.length > 0 && (
            <>
              <Table trades={trades.slice(0, FIRST)} cik={cik} label="Latest insider trades" />
              {trades.length > FIRST && (
                <ShowMore count={trades.length - FIRST}>
                  <Table trades={trades.slice(FIRST)} cik={cik} label="Earlier insider trades" />
                </ShowMore>
              )}
            </>
          )}
          <p className={styles.fine}>
            From the Form 4 reports that officers, directors and owners of more than 10% file
            with the SEC within two business days of a trade. Only open-market purchases and
            sales are shown, not grants, option exercises or gifts. Insiders sell for many
            reasons (taxes, diversification, plans set months ahead); purchases with their own
            money are rarer, and studies find them more telling. Not a recommendation.{" "}
            <Link href="/about#insiders">How is this compiled?</Link>
          </p>
        </>
      )}
    </section>
  );
}

function Table({ trades, cik, label }: { trades: InsiderTrade[]; cik: number; label: string }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Insider</th>
            <th scope="col">Trade</th>
            <th scope="col" className={styles.num}>Shares</th>
            <th scope="col" className={styles.num}>Price</th>
            <th scope="col" className={styles.num}>Value</th>
            <th scope="col"><span className="visually-hidden">Filing</span></th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => {
            const v = tradeValue(t);
            const name = ownerName(t.ownerName);
            return (
              <tr key={`${t.accessionNo}-${t.seq}`} data-testid="insider-row" data-code={t.code}>
                <td className={`${styles.date} ${styles.when}`}>{formatDate(t.tradeDate)}</td>
                <td className={styles.who}>
                  <span className={styles.name}>{name}</span>
                  <span className={styles.role}>{t.ownerRole}</span>
                </td>
                <td className={styles.what}>
                  <span className={t.code === "P" ? styles.buy : styles.sell}>
                    {t.code === "P" ? "Bought" : "Sold"}
                  </span>
                  {t.planned && (
                    <span className={styles.tag} title="Under a Rule 10b5-1 trading plan set up in advance">
                      Planned
                    </span>
                  )}
                  {t.afterExercise && (
                    <span className={styles.tag} title="Shares received the same day by exercising options">
                      After option exercise
                    </span>
                  )}
                </td>
                <td className={`${styles.num} ${styles.shares}`}>
                  {formatShares(t.shares)}
                  <span className={styles.phone}> shares at {formatPrice(t.price)}</span>
                </td>
                <td className={`${styles.num} ${styles.price}`}>{formatPrice(t.price)}</td>
                <td className={`${styles.num} ${styles.value}`}>{v == null ? "—" : `$${formatCompact(v)}`}</td>
                <td className={styles.link}>
                  <a href={filingIndexUrl(cik, t.accessionNo)} target="_blank" rel="noopener noreferrer">
                    Form 4<span className="visually-hidden"> by {name} on SEC EDGAR</span>
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
