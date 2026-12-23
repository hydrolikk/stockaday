import Link from "next/link";
import type { CorrelationMetrics, CorrelationPeer } from "@/lib/analytics";
import { ABOUT } from "@/lib/analytics";
import { formatRho, leastNote } from "@/lib/correlation";
import { formatDate } from "@/lib/format";
import { companyName } from "@/lib/names";
import { PageLink } from "./PageLink";
import styles from "./Correlations.module.css";

type Names = Map<number, { name: string; sector: string | null }>;

function PeerList({ title, peers, names, testId, note }: {
  title: string; peers: CorrelationPeer[]; names: Names; testId: string; note?: string | null;
}) {
  return (
    <div className={styles.list} data-testid={testId}>
      <h4 className={styles.listTitle}>{title}</h4>
      {note && <p className={styles.note}>{note}</p>}
      {peers.length === 0 ? (
        <p className={styles.note}>No other stock to compare with.</p>
      ) : (
        <ol className={styles.rows}>
          {peers.map(([id, ticker, rho, obs]) => {
            const info = names.get(id);
            return (
              <li key={id} className={styles.row} data-testid={`${testId}-row`}>
                <PageLink href={`/stock/${encodeURIComponent(ticker)}`} className={styles.ticker}>
                  {ticker}
                </PageLink>
                <span className={styles.name} title={info?.sector ?? undefined}>
                  {info ? companyName(info.name) : ""}
                </span>
                <span className={styles.bar} aria-hidden="true">
                  <i data-sign={rho < 0 ? "neg" : "pos"} style={{ width: `${Math.abs(rho) * 100}%` }} />
                </span>
                <span className={`num ${styles.rho}`} title={`Over ${obs} sessions`}>
                  {formatRho(rho)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Metric 7, below the financial ratios: correlation of daily returns with every other stock. */
export function Correlations({ ticker, metrics, names }: {
  ticker: string; metrics: CorrelationMetrics | undefined; names: Names;
}) {
  if (!metrics) return null;
  return (
    <section id="peers" className="open-section" aria-labelledby="correlation-title" data-testid="correlations">
      <h2 id="correlation-title" className="section-title">Stocks that move alike</h2>
      {metrics.status !== "ok" || !metrics.raw ? (
        <p className="muted" style={{ margin: 0 }} data-testid="correlations-na">
          Not available: {ticker} needs at least {metrics.min_obs ?? 200} daily returns over the
          last year.
        </p>
      ) : (
        <>
          <p className={styles.lead}>
            Correlation of daily returns with
            the {((metrics.stocks ?? 1) - 1).toLocaleString("en-US")} other stocks we follow that
            trade at least $1 million a day, over the year to {formatDate(metrics.end ?? "")}: +1 moves the same way every day,
            −1 the opposite way, 0 no relation. Share classes of the same company are left out.
          </p>
          <div className={styles.grid}>
            <h3 className={styles.kind}>
              All daily moves
              <span className={styles.sub}>Mostly the whole market moving together</span>
            </h3>
            <PeerList title={`Moves most like ${ticker}`} peers={metrics.raw.most} names={names}
              testId="corr-raw-most" />
            <PeerList title={`Moves most against ${ticker}`} peers={metrics.raw.least}
              names={names} testId="corr-raw-least" note={leastNote(metrics.raw.least, ticker)} />
            {metrics.adjusted && (
              <>
                <h3 className={styles.kind}>
                  With the market taken out
                  <span className={styles.sub}>
                    What is left of each day&apos;s move once the S&amp;P 500&apos;s share is removed
                  </span>
                </h3>
                <PeerList title={`Moves most like ${ticker}`} peers={metrics.adjusted.most}
                  names={names} testId="corr-adj-most" />
                <PeerList title={`Moves most against ${ticker}`} peers={metrics.adjusted.least}
                  names={names} testId="corr-adj-least"
                  note={leastNote(metrics.adjusted.least, ticker)} />
              </>
            )}
          </div>
          <p className={styles.fine}>
            Correlation is not causation, and a past relation can change.{" "}
            <Link href={ABOUT.correlation}>How is this calculated?</Link>
          </p>
        </>
      )}
    </section>
  );
}
