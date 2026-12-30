import type { Metadata } from "next";
import Link from "next/link";
import { BreadthChart, HighsLowsChart } from "@/components/MarketCharts";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { formatDate, formatPercent } from "@/lib/format";
import { PERIODS, breadthSentence, cellTitle, heat } from "@/lib/market";
import { getBreadth, getSectorTable } from "@/lib/marketData";
import styles from "@/components/Market.module.css";
import { canonical } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "The market",
  description:
    "How many stocks are rising with the market, and which sectors have led or lagged the S&P 500.",
  alternates: canonical("/market"),
};

const HEAT_CLASS: Record<number, string | undefined> = {
  3: styles.h3p, 2: styles.h2p, 1: styles.h1p, [-1]: styles.h1m, [-2]: styles.h2m, [-3]: styles.h3m,
};

/** "+4.2%"; phones drop the "%", which the table's first header says once. */
function Return({ value }: { value: number | null }) {
  const text = formatPercent(value, 1);
  if (!text.endsWith("%")) return text;
  return <>{text.slice(0, -1)}<span className={styles.wide}>%</span></>;
}

// The market page (SPEC §5.14): breadth (§6.9) and sector performance, for every reader.
export default async function MarketPage() {
  const [breadth, sectors] = await Promise.all([getBreadth(), getSectorTable()]);
  const sentence = breadthSentence(breadth);
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">The market</h1>
        <p className="page-intro">
          The stock of the day in context: how many stocks are rising with the market, and
          which sectors have led or lagged it. Updated every night after the close.
        </p>

        <section className="open-section" aria-labelledby="breadth-title" data-testid="breadth">
          <h2 id="breadth-title" className="section-title">Market breadth</h2>
          {!sentence ? (
            <p className="muted" style={{ margin: 0 }} data-testid="breadth-missing">
              Computed nightly: not available yet.
            </p>
          ) : (
            <>
              <p className={styles.lead} data-testid="breadth-sentence">{sentence}</p>
              <div className={styles.charts}>
                <div>
                  <h3 className={styles.h3}>Stocks above their averages</h3>
                  <BreadthChart rows={breadth} />
                </div>
                <div>
                  <h3 className={styles.h3}>New 52-week highs and lows</h3>
                  <HighsLowsChart rows={breadth} />
                </div>
              </div>
              <p className={styles.fine}>
                Over every NYSE and Nasdaq stock we follow, including ones delisted since, on the
                days they traded; with dividends reinvested. An index can rise on a few large
                stocks while most fall: breadth shows how many take part. Not a forecast.{" "}
                <Link href="/about#breadth">How is this calculated?</Link>
              </p>
            </>
          )}
        </section>

        <section className="open-section" aria-labelledby="sectors-title" data-testid="sectors">
          <h2 id="sectors-title" className="section-title">Sector performance</h2>
          {!sectors ? (
            <p className="muted" style={{ margin: 0 }} data-testid="sectors-missing">
              Computed nightly: not available yet.
            </p>
          ) : (
            <>
              <p className={styles.lead}>
                Each sector&apos;s total return (an equal-weighted index of its stocks, dividends
                reinvested) up to {formatDate(sectors.date)}, sorted by the last 3 months. The
                shade shows how far it is ahead of or behind the S&amp;P 500 over the same period.
              </p>
              <div className={styles.scroll}>
                <table className={styles.heat} data-testid="sector-table">
                  <thead>
                    <tr>
                      <th scope="col">
                        Sector<span className={`${styles.count} ${styles.narrow}`}>returns in %</span>
                      </th>
                      {PERIODS.map((p) => (
                        <th key={p.key} scope="col" aria-label={p.label}>
                          <span className={styles.wide}>{p.label}</span>
                          <span className={styles.narrow}>{p.short}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className={styles.market} data-testid="sector-row-sp500">
                      <td>S&amp;P 500<span className={styles.count}>price index</span></td>
                      {PERIODS.map((p) => (
                        <td key={p.key}><Return value={sectors.sp500[p.key]} /></td>
                      ))}
                    </tr>
                    {sectors.sectors.map((row) => (
                      <tr key={row.name} data-testid="sector-row" data-sector={row.name}>
                        <td>
                          {row.name}
                          {row.stocks != null && <span className={styles.count}>{row.stocks} {row.stocks === 1 ? "stock" : "stocks"}</span>}
                        </td>
                        {PERIODS.map((p) => {
                          const h = heat(row.returns[p.key], sectors.sp500[p.key]);
                          return (
                            <td key={p.key} className={HEAT_CLASS[h]} data-heat={h}
                              title={cellTitle(row.returns[p.key], sectors.sp500[p.key])}>
                              <Return value={row.returns[p.key]} />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.scale} aria-label="Shade scale">
                <span className={styles.h3m}>7+ points behind</span>
                <span className={styles.h2m}>3–7</span>
                <span className={styles.h1m}>1–3</span>
                <span>within 1 point</span>
                <span className={styles.h1p}>1–3</span>
                <span className={styles.h2p}>3–7</span>
                <span className={styles.h3p}>7+ points ahead</span>
              </p>
              <h3 className={styles.h3}>The textbook rotation</h3>
              <p className={styles.lead} style={{ margin: 0 }}>
                Markets move ahead of the economy, and sectors tend to lead in a familiar order
                through a cycle (Owen and Griffiths, <i>Mapping the Markets</i>, 2006):
              </p>
              <ol className={styles.cycle}>
                <li>Near the low, as interest rates are expected to fall: banks and other financials.</li>
                <li>As the recovery shows: consumer-driven stocks, such as retailers.</li>
                <li>In the confident middle: growth stocks, and later property.</li>
                <li>Late, as the economy runs hot: energy and materials.</li>
                <li>Into the downturn: consumer staples, utilities and health care hold up best.</li>
              </ol>
              <p className={styles.fine}>
                The phases are clear only in hindsight, and real cycles rarely follow the script:
                this is a way to read the table, not a timing signal.{" "}
                <Link href="/about#sectors">How is this calculated?</Link>
              </p>
            </>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
