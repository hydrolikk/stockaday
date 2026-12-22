import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageLink } from "@/components/PageLink";
import { Paywall } from "@/components/Paywall";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { type CompareSection, compareSections } from "@/lib/compare";
import { formatPercent, formatPrice } from "@/lib/format";
import { companyName } from "@/lib/names";
import { getViewer } from "@/lib/viewer";
import { MAX_COMPARE, MAX_WATCH, comparatorData, watchlist } from "@/lib/watchlist";
import { AddStock, CompareToggle, RemoveStock, TakeOut } from "./WatchControls";
import styles from "./watchlist.module.css";

// The watchlist and its comparator (SPEC §5.12), for members.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Watchlist", robots: { index: false } };

const tone = (v: number | null) => (v == null || v === 0 ? undefined : v > 0 ? styles.gain : styles.loss);

export default async function WatchlistPage() {
  const viewer = await getViewer();
  if (!viewer.accounts) redirect("/");
  if (!viewer.user) redirect("/auth/sign-in?next=/watchlist");
  if (!viewer.premium) {
    return (
      <>
        <SiteHeader />
        <main className="container">
          <Paywall viewer={viewer} title="Watchlist">
            <p className="muted" style={{ margin: 0 }}>
              Members keep a watchlist of up to {MAX_WATCH} stocks and compare up to {MAX_COMPARE} of
              them side by side: prices, valuation, risk and financial ratios.
            </p>
          </Paywall>
        </main>
        <SiteFooter />
      </>
    );
  }

  const rows = await watchlist(viewer.user.id);
  const compared = rows.filter((r) => r.compared);
  const data = await comparatorData(compared.map((r) => r.id));
  const sections = compareSections(data.map((d) => ({
    ticker: d.stock.ticker, stats: d.stats, fundamentals: d.fundamentals, metrics: d.analytics?.metrics ?? null,
  })));
  const full = compared.length >= MAX_COMPARE;

  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">Watchlist</h1>
        <p className="page-intro">
          Tick up to {MAX_COMPARE} stocks to compare them side by side. A green mark shows the best
          value where one side is better.
        </p>

        <section className="open-section" aria-labelledby="comparator-title" data-testid="comparator">
          <h2 id="comparator-title" className={`section-title ${styles.h2}`}>
            Comparator <span className={styles.count}>{data.length} of {MAX_COMPARE}</span>
          </h2>
          {data.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              {rows.length ? "Tick stocks in your watchlist below to compare them." : "Add stocks to your watchlist below, then compare them here."}
            </p>
          ) : (
            <div className={styles.scroll} data-testid="compare-scroll">
              <table className={styles.grid} style={{ ["--cols" as string]: data.length }}>
                <thead>
                  <tr>
                    <td className={styles.corner} />
                    {data.map((d) => (
                      <th key={d.stock.id} scope="col" className={styles.col} data-testid="compare-col">
                        <span className={styles.colHead}>
                          <PageLink href={`/stock/${encodeURIComponent(d.stock.ticker)}`} className={`num ${styles.colTicker}`}>
                            {d.stock.ticker}
                          </PageLink>
                          <TakeOut id={d.stock.id} ticker={d.stock.ticker} />
                        </span>
                        <span className={styles.colName}>{companyName(d.stock.securityName)}</span>
                        <span className={styles.colSector}>{d.stock.sector ?? "—"}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                {sections.map((s) => <Section key={s.id} section={s} cols={data.length} />)}
              </table>
            </div>
          )}
        </section>

        <section className="open-section" aria-labelledby="watchlist-title">
          <h2 id="watchlist-title" className={`section-title ${styles.h2}`}>
            Your stocks <span className={styles.count}>{rows.length} of {MAX_WATCH}</span>
          </h2>
          <AddStock full={rows.length >= MAX_WATCH} />
          {rows.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Nothing here yet. Search for a stock to add it.</p>
          ) : (
            <table className={styles.list} data-testid="watchlist">
              <thead>
                <tr>
                  <th scope="col">Stock</th>
                  <th scope="col" className={styles.hidePhone}>Sector</th>
                  <th scope="col" className={styles.right}>Last close</th>
                  <th scope="col" className={styles.right}>1 day</th>
                  <th scope="col"><span className="visually-hidden">Compare and remove</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid="watch-row" data-ticker={r.ticker}>
                    <td>
                      <PageLink href={`/stock/${encodeURIComponent(r.ticker)}`} className={`num ${styles.ticker}`}>{r.ticker}</PageLink>
                      <span className={styles.name}>{companyName(r.name)}</span>
                      {!r.active && <span className={styles.badge}>Delisted</span>}
                    </td>
                    <td className={styles.hidePhone}>{r.sector ?? "—"}</td>
                    <td className={`num ${styles.right}`}>{formatPrice(r.lastClose)}</td>
                    <td className={`num ${styles.right} ${tone(r.change1d) ?? ""}`}>{formatPercent(r.change1d)}</td>
                    <td className={styles.actions}>
                      <CompareToggle id={r.id} ticker={r.ticker} on={r.compared} disabled={full && !r.compared} />
                      <RemoveStock id={r.id} ticker={r.ticker} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function Section({ section, cols }: { section: CompareSection; cols: number }) {
  return (
    <tbody>
      <tr className={styles.sectionRow}>
        <th scope="colgroup" colSpan={cols + 1}>
          {/* The cell spans every column, so the title inside it is what stays put. */}
          <span className={styles.sectionLabel} data-testid="compare-section">
            {section.label}
            {section.note && <span className={styles.note}>{section.note}</span>}
          </span>
        </th>
      </tr>
      {section.rows.map((r) => (
        <tr key={r.id} data-testid={`compare-row-${r.id}`}>
          <th scope="row" className={styles.rowHead}>
            {r.label}
            {r.better && <span className={styles.better}>{r.better === "higher" ? "Higher is better" : "Lower is better"}</span>}
          </th>
          {r.cells.map((c, i) => {
            const best = r.best.includes(i);
            return (
              <td key={i} className={`num ${best ? styles.best : ""}`} title={c.why ?? undefined} data-best={best || undefined}>
                {c.text}
                {c.sub && <span className={styles.sub}>{c.sub}</span>}
                {best && <span className="visually-hidden"> (best)</span>}
              </td>
            );
          })}
        </tr>
      ))}
    </tbody>
  );
}
