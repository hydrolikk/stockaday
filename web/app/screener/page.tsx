import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageLink } from "@/components/PageLink";
import { Paywall } from "@/components/Paywall";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { isDemo } from "@/lib/demo";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import { companyName } from "@/lib/names";
import { BAND_LABEL, ZONE_LABEL } from "@/lib/scores";
import {
  MIN_DOLLARS, MIN_PRICE, PRESETS, type Screen, type ScreenRow, buyersText, capText, filterCount, matchText, pageCount,
  parseScreen, pastText, peText, presetOf, screenHref, swingsText, trendText,
} from "@/lib/screener";
import { presetCounts, runScreen, screenSectors } from "@/lib/screenerData";
import { getViewer } from "@/lib/viewer";
import { ScreenForm } from "./ScreenForm";
import styles from "./screener.module.css";

// The screener (SPEC §5.15), for members: every stock, filtered by size, valuation, price swings,
// trend, financial scores and insider buying. The demo has none of the scores, so it has no screener.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Screener", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ScreenerPage({ searchParams }: Props) {
  if (isDemo()) notFound();
  const viewer = await getViewer();
  if (!viewer.premium) {
    const counts = await presetCounts();
    return (
      <>
        <SiteHeader />
        <main className="container">
          <Paywall viewer={viewer} title="Screener">
            <p className="muted" style={{ margin: 0 }}>
              Members filter every stock we follow by size, P/E, price swings, trend, financial
              strength, bankruptcy risk and insider buying.
            </p>
            {counts && (
              <dl className={styles.teaser} data-testid="screener-teaser">
                {PRESETS.filter((p) => counts[p.id] > 0).map((p) => (
                  <div key={p.id}>
                    <dt>{p.label}</dt>
                    <dd className="num">{matchText(counts[p.id])}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Paywall>
        </main>
        <SiteFooter />
      </>
    );
  }

  const [params, sectors] = await Promise.all([searchParams, screenSectors()]);
  const asked = parseScreen(params, sectors);
  const [result, counts] = await Promise.all([runScreen(asked), presetCounts()]);
  const screen: Screen = { ...asked, page: result?.page ?? 1 };
  const preset = presetOf(screen);

  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">Screener</h1>
        <p className="page-intro">
          Find stocks by their numbers. Prices, sizes and insider trades are updated every night,
          the scores every Sunday.
        </p>
        {!result ? (
          <p className="muted" data-testid="screener-missing">
            The screener opens after tonight&rsquo;s update.
          </p>
        ) : (
          <>
            <ul className={styles.presets} aria-label="Ready-made screens">
              {PRESETS.map((p) => (
                <li key={p.id}>
                  <Link
                    href={screenHref({ choices: p.choices })} scroll={false} title={p.text} className={styles.preset}
                    aria-current={preset === p.id ? "true" : undefined} data-testid={`preset-${p.id}`}
                  >
                    {p.label}{counts && <span className="num">{counts[p.id].toLocaleString("en-US")}</span>}
                  </Link>
                </li>
              ))}
            </ul>
            <ScreenForm
              screen={screen} sectors={sectors}
              summary={
                <p className={styles.found} role="status" data-testid="screen-total">
                  <b>{matchText(result.total)}</b>
                  {filterCount(screen) > 0 && (
                    <Link href={screenHref({ sort: screen.sort })} scroll={false}>Clear filters</Link>
                  )}
                </p>
              }
            />
            <div className={styles.results}>
              {result.rows.length === 0 ? (
                <p className="muted" style={{ margin: 0 }} data-testid="screen-empty">
                  Take a filter off to see more stocks.
                </p>
              ) : <Results rows={result.rows} />}
              <Pages screen={screen} total={result.total} />
            </div>
            <div className={styles.notes}>
              <p>
                <b>Not every stock has every score.</b> Foreign companies file other reports, banks
                and insurers have no bankruptcy score, and a P/E history needs years of profits.
                A filter leaves out the stocks without its figure.
              </p>
              <p>
                Stocks under ${MIN_PRICE}, or trading less than ${MIN_DOLLARS.toLocaleString("en-US")} on
                a usual day, stay out unless you include them: they are the most at risk of being delisted.
              </p>
              <p>
                A screen is a place to start reading, not advice.
                {result.day && <> Prices of {formatDate(result.day)}.</>}{" "}
                <Link href="/about#screener">What each filter means</Link>
              </p>
            </div>
          </>
        )}
      </main>
      <SiteFooter />
    </>
  );
}

const tone = (v: number | null) => (v == null || v === 0 ? undefined : v > 0 ? styles.gain : styles.loss);

// A table on wide screens; on phones each row becomes a block, its figures labelled (data-label).
// The roles keep it a table for screen readers there too.
function Results({ rows }: { rows: ScreenRow[] }) {
  return (
    <table role="table" className={styles.table} data-testid="screen-results">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">Stock</th>
          <th role="columnheader" scope="col">Last close</th>
          <th role="columnheader" scope="col">Size</th>
          <th role="columnheader" scope="col">P/E</th>
          <th role="columnheader" scope="col">Swings a year</th>
          <th role="columnheader" scope="col">12-month trend</th>
          <th role="columnheader" scope="col">Finances</th>
          <th role="columnheader" scope="col">Bankruptcy risk</th>
          <th role="columnheader" scope="col">Insiders, 90 days</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((r) => (
          <tr key={r.id} role="row" data-testid="screen-row" data-ticker={r.ticker}>
            <th role="rowheader" scope="row" className={styles.stock}>
              <PageLink href={`/stock/${encodeURIComponent(r.ticker)}`} className="ticker-symbol">{r.ticker}</PageLink>
              <span className={styles.name}>{companyName(r.name)}</span>
              <span className={styles.sub}>{r.sector ?? "—"}</span>
            </th>
            <td role="cell" className={`num ${styles.price}`}>
              {formatPrice(r.close)}
              <span className={`${styles.sub} ${tone(r.change1d) ?? ""}`}>{formatPercent(r.change1d)}</span>
            </td>
            <td role="cell" className="num" data-label="Size">{capText(r.cap)}</td>
            <td role="cell" className="num" data-label="P/E">
              {peText(r.pe)}
              {pastText(r.pePercentile) && <span className={styles.sub}>{pastText(r.pePercentile)}</span>}
            </td>
            <td role="cell" className="num" data-label="Swings a year">{swingsText(r.swings)}</td>
            <td role="cell" data-label="12-month trend">{trendText(r.momentum)}</td>
            <td role="cell" className="num" data-label="Finances">
              {r.strength ? `${BAND_LABEL[r.strength]} ${r.strengthScore ?? "–"}/9` : "—"}
            </td>
            <td role="cell" data-label="Bankruptcy risk">{r.zone ? ZONE_LABEL[r.zone] : "—"}</td>
            <td role="cell" className={`num ${r.buyers ? "" : styles.none}`} data-label="Insiders, 90 days">
              {buyersText(r.buyers)}
              {r.bought > 0 && <span className={styles.sub}>{capText(r.bought)}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Pages({ screen, total }: { screen: Screen; total: number }) {
  const last = pageCount(total);
  if (last === 1) return null;
  const to = (page: number) => screenHref({ ...screen, page });
  return (
    <nav className={styles.pages} aria-label="Pages of results" data-testid="screen-pages">
      {screen.page > 1 ? <Link href={to(screen.page - 1)} rel="prev">Previous</Link> : <span />}
      <span className="num">Page {screen.page} of {last}</span>
      {screen.page < last ? <Link href={to(screen.page + 1)} rel="next">Next</Link> : <span />}
    </nav>
  );
}
