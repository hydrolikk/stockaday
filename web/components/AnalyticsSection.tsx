import Link from "next/link";
import type { ReactNode } from "react";
import { DrawdownChart, EarningsChart, TrendChart, YtdChart } from "@/components/AnalyticsCharts";
import {
  ABOUT, type Analytics, betaSentence, earningsSentence, formatMultiple, formatPercentile,
  formatPoints, formatRatio, formatShare, spikeRows, unavailableReason, volatilitySentence,
} from "@/lib/analytics";
import { FinancialRatios } from "@/components/FinancialRatios";
import { ShowMore } from "@/components/ShowMore";
import type { ChartEvent } from "@/lib/events";
import { formatCompact, formatDate, formatPercent } from "@/lib/format";
import type { Point } from "@/lib/ranges";
import type { StatementRow } from "@/lib/ratios";
import { rankEvents } from "@/lib/relevance";
import { PHASE_LABEL, phaseSentence, rangeSentence, versus } from "@/lib/trend";
import styles from "./AnalyticsSection.module.css";

function Card({ id, title, children, wide }: {
  id: keyof typeof ABOUT; title: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <article className={`${styles.card} ${wide ? styles.wide : ""}`} aria-labelledby={`a-${id}`}
      data-testid={`card-${id}`}>
      <h3 id={`a-${id}`} className={styles.cardTitle}>{title}</h3>
      {children}
      <p className={styles.how}><Link href={ABOUT[id]}>How is this calculated?</Link></p>
    </article>
  );
}

function Figures({ items }: { items: { label: string; value: string; testId?: string; note?: string }[] }) {
  return (
    <dl className={styles.figures}>
      {items.map((it) => (
        <div key={it.label}>
          <dt>{it.label}</dt>
          <dd className="num" data-testid={it.testId}>
            {it.value}
            {it.note && <span className={styles.figNote}>{it.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function NotAvailable({ text, testId }: { text: string; testId: string }) {
  return <p className={styles.na} data-testid={testId}>{text}</p>;
}

/** A spike's filings and headlines: the most telling one, the others behind "See more". */
function SpikeEvents({ events }: { events: ChartEvent[] }) {
  const [first, ...rest] = events;
  const link = (ev: ChartEvent) => (
    <li key={ev.id}><a href={ev.url} target="_blank" rel="noopener noreferrer">{ev.title}</a></li>
  );
  return (
    <>
      <ul className={styles.spikeEvents}>{link(first)}</ul>
      {rest.length > 0 && (
        <ShowMore count={rest.length} inline>
          <ul className={styles.spikeEvents}>{rest.map(link)}</ul>
        </ShowMore>
      )}
    </>
  );
}

export function AnalyticsSection({
  analytics, ticker, securityName, events, daily, statements, cik, sector,
}: {
  analytics: Analytics | null; ticker: string; securityName: string; events: ChartEvent[]; daily: Point[];
  statements: { rows: StatementRow[]; urls: Record<string, string> };
  cik: number | null; sector: string | null;
}) {
  if (!analytics) {
    return (
      <section id="analytics" className="open-section" aria-labelledby="analytics-title">
        <h2 id="analytics-title" className="section-title">Analytics</h2>
        <p className="muted" style={{ margin: 0 }} data-testid="analytics-missing">
          Analytics are computed nightly and are not available for this stock yet.
        </p>
      </section>
    );
  }
  const { metrics: m, series: s } = analytics;
  const e = m.earnings;
  const v = m.volatility;
  const y = m.ytd;
  const dd = m.drawdown;
  const vol = m.volume;
  const previous = new Map<string, string>();
  for (let i = 1; i < daily.length; i++) previous.set(daily[i][0], daily[i - 1][0]);
  const spikes = spikeRows(s.spikes ?? [], events, previous)
    .map((r) => ({ ...r, events: rankEvents(r.events, r.session, { securityName, ticker }) }));

  return (
    <section id="analytics" className="open-section" aria-labelledby="analytics-title" data-testid="analytics"
      data-as-of={analytics.asOf}>
      <h2 id="analytics-title" className="section-title">Analytics</h2>
      <p className={styles.asOf}>
        Based on total returns (dividends reinvested) up to {formatDate(analytics.asOf)}.
      </p>
      <div className={styles.grid}>
        <Card id="earnings" title="Earnings reaction">
          {unavailableReason("earnings", m) ? (
            <NotAvailable text={unavailableReason("earnings", m)!} testId="earnings-na" />
          ) : (
            <>
              <p className={styles.lead} data-testid="earnings-sentence">{earningsSentence(e)}</p>
              <Figures items={[
                { label: "Average move", value: formatShare(e.mean_abs_r, 2), testId: "earnings-mean-abs",
                  note: `normal day ${formatShare(e.normal_mean_abs_r, 2)}` },
                { label: "Multiple", value: formatMultiple(e.multiple), testId: "earnings-multiple" },
                { label: "Average return", value: formatPercent(e.mean_r), testId: "earnings-mean" },
                { label: "Vs S&P 500", value: formatPercent(e.mean_ar), testId: "earnings-ar", note: "average abnormal return" },
                { label: "Days up", value: formatShare(e.share_up, 0), testId: "earnings-up",
                  note: `of the last ${e.n} releases` },
              ]} />
              {s.earnings && s.earnings.length > 0 && (
                <>
                  <EarningsChart events={s.earnings} ticker={ticker} />
                  <details className={styles.table}>
                    <summary>Data table</summary>
                    <table className="num">
                      <thead><tr><th scope="col">Earnings day</th><th scope="col">{ticker}</th><th scope="col">S&amp;P 500</th><th scope="col">Abnormal</th></tr></thead>
                      <tbody>
                        {[...s.earnings].reverse().map(([d, r, rm]) => (
                          <tr key={d}><td>{formatDate(d)}</td><td>{formatPercent(r)}</td><td>{formatPercent(rm)}</td><td>{formatPercent(r - rm)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                </>
              )}
            </>
          )}
        </Card>

        <Card id="volatility" title="Volatility and beta">
          {unavailableReason("volatility", m) ? (
            <NotAvailable text={unavailableReason("volatility", m)!} testId="volatility-na" />
          ) : (
            <>
              {volatilitySentence(v) && <p className={styles.lead} data-testid="volatility-sentence">{volatilitySentence(v)}</p>}
              {betaSentence(v) && <p className={styles.lead} data-testid="beta-sentence">{betaSentence(v)}</p>}
              <Figures items={[
                { label: "Volatility (1 year)", value: formatShare(v.sigma), testId: "vol-sigma",
                  note: `S&P 500 ${formatShare(v.sigma_market)}` },
                { label: "Beta", value: formatRatio(v.beta), testId: "vol-beta" },
                { label: "Correlation", value: formatRatio(v.rho), testId: "vol-rho" },
                { label: "R²", value: formatShare(v.r2, 0), testId: "vol-r2", note: "of daily moves explained by the market" },
              ]} />
              <p className={styles.fine}>
                Annualised from {v.obs} daily returns; beta from {v.beta_obs} days with both stock
                and S&amp;P 500 returns.
              </p>
            </>
          )}
        </Card>

        <Card id="ytd" title="Year to date vs sector" wide>
          {unavailableReason("ytd", m) ? (
            <NotAvailable text={unavailableReason("ytd", m)!} testId="ytd-na" />
          ) : (
            <>
              <Figures items={[
                { label: ticker, value: formatPercent(y.stock, 1), testId: "ytd-stock" },
                ...(y.sector_status === "ok" ? [
                  { label: `${y.sector} sector`, value: formatPercent(y.sector_ytd, 1), testId: "ytd-sector" },
                  { label: "Difference", value: formatPoints(y.diff_pp), testId: "ytd-diff" },
                  { label: "Rank in sector", value: `${formatPercentile(y.percentile)} percentile`,
                    testId: "ytd-percentile", note: `among ${y.peers} other ${y.peers === 1 ? "stock" : "stocks"}` },
                ] : []),
              ]} />
              {y.sector_status !== "ok" && (
                <p className={styles.fine} data-testid="ytd-sector-na">
                  {y.sector_status === "no_sector"
                    ? "No sector comparison: the stock has no sector."
                    : "No sector comparison: the sector index has no value at the start of the year."}
                </p>
              )}
              <p className={styles.fine}>Since the close on {formatDate(y.y0!)}, rebased to 100.</p>
              {s.ytd && s.ytd.length > 1 && <YtdChart points={s.ytd} ticker={ticker} sector={y.sector} />}
            </>
          )}
        </Card>

        <Card id="drawdown" title="Drawdown">
          {unavailableReason("drawdown", m) ? (
            <NotAvailable text={unavailableReason("drawdown", m)!} testId="drawdown-na" />
          ) : (
            <>
              <Figures items={[
                { label: "Current", value: formatPercent(dd.current, 1), testId: "dd-current" },
                { label: "Maximum", value: formatPercent(dd.max_dd, 1), testId: "dd-max",
                  note: dd.peak && dd.trough ? `${formatDate(dd.peak)} to ${formatDate(dd.trough)}` : undefined },
                { label: "Recovered", testId: "dd-recovery",
                  value: dd.recovery ? formatDate(dd.recovery) : (dd.max_dd ?? 0) < 0 ? "Not yet" : "—" },
              ]} />
              <p className={styles.fine}>Since {formatDate(dd.from!)}, from the running peak of the total return.</p>
              {s.drawdown && s.drawdown.length > 1 && <DrawdownChart points={s.drawdown} ticker={ticker} />}
            </>
          )}
        </Card>

        <Card id="volume" title="Volume spikes">
          {unavailableReason("volume", m) ? (
            <NotAvailable text={unavailableReason("volume", m)!} testId="volume-na" />
          ) : (
            <>
              <Figures items={[
                { label: "Spikes (1 year)", value: String(vol.spikes), testId: "vol-spikes" },
                { label: "Spikes with nearby news or filings", value: vol.spikes ? `${vol.explained} of ${vol.spikes}` : "—",
                  testId: "vol-explained", note: vol.spikes ? "that day or the trading day before" : undefined },
              ]} />
              {spikes.length === 0 ? (
                <p className={styles.fine}>No session in the last year traded 3 standard deviations above its usual volume.</p>
              ) : (
                <ul className={styles.spikes} data-testid="spike-list">
                  {spikes.map((r) => (
                    <li key={r.session} data-testid="spike" data-explained={r.explained ? "1" : "0"}>
                      <span className={styles.spikeHead}>
                        <span className="num">{formatDate(r.session)}</span>
                        <span className="num muted">{formatCompact(r.volume)} shares · z {r.z.toFixed(1)}</span>
                      </span>
                      {r.events.length ? (
                        <SpikeEvents events={r.events} />
                      ) : (
                        <span className={styles.unexplained}>No filing or headline that day or the trading day before</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className={styles.fine}>
                News close to a spike may not be what caused it. The headline or filing that says most
                about the move comes first. Spikes also stand out among the price chart’s volume bars.
              </p>
            </>
          )}
        </Card>

        <Card id="trend" title="Where the price sits" wide>
          {!m.trend ? (
            <NotAvailable text="Computed nightly: not available for this stock yet." testId="trend-na" />
          ) : m.trend.status !== "ok" ? (
            <NotAvailable testId="trend-na"
              text={`Insufficient data: ${m.trend.obs} sessions of prices; at least ${m.trend.min_obs ?? 272} are needed.`} />
          ) : (
            <>
              <p className={styles.lead} data-testid="trend-sentence">
                <span className={styles.phase} data-testid="trend-phase">{PHASE_LABEL[m.trend.phase ?? "sideways"]}.</span>{" "}
                {phaseSentence(ticker, m.trend)} {rangeSentence(m.trend)}
              </p>
              <Figures items={[
                { label: "Price vs 50-day average", value: versus(m.trend.close, m.trend.ma50), testId: "trend-vs50" },
                { label: "Price vs 200-day average", value: versus(m.trend.close, m.trend.ma200), testId: "trend-vs200" },
                { label: "200-day average, last month", value: formatPercent(m.trend.ma200_change, 1), testId: "trend-slope" },
                { label: "12-month return rank", testId: "trend-rs",
                  value: m.trend.rs_percentile != null ? formatPercentile(m.trend.rs_percentile) : "—",
                  note: m.trend.rs_peers ? "percentile, all stocks" : undefined },
              ]} />
              {s.trend && s.trend.length > 1 && <TrendChart points={s.trend} ticker={ticker} />}
              <p className={styles.fine}>
                A description of the past year, not a forecast: trends end without warning.
              </p>
            </>
          )}
        </Card>

        <FinancialRatios metrics={m.ratios} series={s.ratios} statements={statements}
          ticker={ticker} cik={cik} sector={sector} />
      </div>
    </section>
  );
}
