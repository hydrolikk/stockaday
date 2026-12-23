import Link from "next/link";
import { LeverageChart, SmallBars } from "@/components/AnalyticsCharts";
import { formatDate } from "@/lib/format";
import { formatPercentile } from "@/lib/analytics";
import {
  type Cell, type RatiosMetrics, type RatiosSeries, STATEMENT_ITEMS,
  type StatementRow, cellText, filingUrl, formatItem, formatRatioValue, noteText, periodLabel,
  ratioUnit, sectorStanding, shortPeriodLabel, shortRatioValue, shownGroups, sourceText,
} from "@/lib/ratios";
import base from "./AnalyticsSection.module.css";
import styles from "./FinancialRatios.module.css";

const HOW = "/about#ratios";

function Shell({ id, title, wide, children }: {
  id: string; title: string; wide?: boolean; children: React.ReactNode;
}) {
  return (
    <article id={id} className={`${base.card} ${wide ? base.wide : ""}`} aria-labelledby={`a-${id}`}
      data-testid={`card-${id}`}>
      <h3 id={`a-${id}`} className={base.cardTitle}>{title}</h3>
      {children}
      <p className={base.how}><Link href={HOW}>How is this calculated?</Link></p>
    </article>
  );
}

/** A text and its shorter form for phones; the stylesheet shows one of the two. */
function Fit({ full, short }: { full: React.ReactNode; short: React.ReactNode }) {
  return <><span className={styles.full}>{full}</span><span className={styles.short}>{short}</span></>;
}

function sectorCell(
  sector: RatiosMetrics["sector"], id: string, format: Parameters<typeof formatRatioValue>[1],
  ticker: string, sectorName: string | null,
) {
  const s = sector?.[id];
  if (!s || s[0] == null) {
    const n = s?.[1] ?? 0;
    return { text: "n/a", short: "n/a", why: `Not available: ${n} ${n === 1 ? "company" : "companies"} in the sector ${n === 1 ? "has" : "have"} a value; at least 5 are needed.` };
  }
  const rank = s[2] == null ? "" : ` ${ticker} is at the ${formatPercentile(s[2])} percentile.`;
  return { text: formatRatioValue(s[0], format), short: shortRatioValue(s[0], format), why: `Median of ${s[1]} ${sectorName ?? ""} companies, latest fiscal year.${rank}` };
}

function RatioTable({ m, ticker, sectorName }: { m: RatiosMetrics; ticker: string; sectorName: string | null }) {
  const periods = m.periods ?? [];
  const { groups, hidden } = shownGroups(m.values);
  return (
    <>
    <div className={styles.scroll} data-testid="ratios-table">
      <table className={`${styles.table} num`}>
        <thead>
          <tr>
            <th scope="col" className={styles.name}>Ratio</th>
            {periods.map((p) => {
              const [head, sub] = periodLabel(p.kind, p.end, p.fiscal_year);
              const [shortHead, shortSub] = shortPeriodLabel(p.kind, p.end, p.fiscal_year);
              return (
                <th scope="col" key={`${p.kind}-${p.end}`}>
                  <Fit full={head} short={shortHead} />
                  <span className={styles.sub}><Fit full={sub} short={shortSub} /></span>
                </th>
              );
            })}
            <th scope="col">
              <Fit full="Sector median" short="Sector" />
              <span className={styles.sub}><Fit full={sectorName ?? "No sector"} short="median" /></span>
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.id} data-testid={`ratios-${g.id}`}>
            <tr className={styles.group}>
              {/* The title sits in the pinned name column, so it stays put when the table
                  scrolls sideways on a phone; the rest of the row is an empty filler. */}
              <th scope="rowgroup" className={styles.name}>{g.label}</th>
              <td colSpan={periods.length + 1} aria-hidden="true" />
            </tr>
            {g.ratios.map((r) => {
              const cells: Cell[] = m.values?.[r.id] ?? [];
              const sec = sectorCell(m.sector, r.id, r.format, ticker, sectorName);
              const st = sectorStanding(r, m.sector?.[r.id], sectorName);
              const unit = ratioUnit(r);
              return (
                <tr key={r.id} data-testid={`ratio-${r.id}`}>
                  <th scope="row" className={styles.name}>
                    <span className={styles.label}>
                      <span className={styles.dot} data-standing={st?.standing ?? "none"}
                        data-testid={`standing-${r.id}`} title={st?.text}
                        role={st ? "img" : undefined} aria-label={st?.text}
                        aria-hidden={st ? undefined : true} />
                      <span>
                        <Link href={HOW} title={r.formula}>{r.label}</Link>
                        {unit && <span className={styles.unit}>{`\u00a0${unit}`}</span>}
                      </span>
                    </span>
                  </th>
                  {cells.map((c, i) => {
                    const t = cellText(c, r.format);
                    return (
                      <td key={i} title={t.why ?? undefined} className={t.why ? styles.missing : undefined}
                        data-status={c[1]}>
                        {t.why ? <abbr title={t.why}>{t.text}</abbr>
                          : <Fit full={t.text} short={shortRatioValue(c[0], r.format)} />}
                      </td>
                    );
                  })}
                  <td className={styles.sector} title={sec.why} data-testid={`sector-${r.id}`}>
                    {sec.short === sec.text ? sec.text : <Fit full={sec.text} short={sec.short} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
    <p className={`${base.fine} ${styles.legend}`} data-testid="standing-legend">
      The dot next to each ratio compares {ticker} with the other companies in its sector
      {sectorName ? ` (${sectorName})` : ""}, in the latest fiscal year:{" "}
      <span className={styles.dot} data-standing="good" aria-hidden="true" /> better than most,{" "}
      <span className={styles.dot} data-standing="same" aria-hidden="true" /> about the same,{" "}
      <span className={styles.dot} data-standing="bad" aria-hidden="true" /> worse than most.
      No dot: no sector comparison, or no better side (as for book value per share).
    </p>
    {hidden.length > 0 && (
      <p className={base.fine} data-testid="ratios-hidden">
        Not shown, as {ticker} has no value for {hidden.length === 1 ? "it" : "them"}:{" "}
        {hidden.join(", ")}.
      </p>
    )}
    </>
  );
}

function Numbers({ rows, urls, cik }: { rows: StatementRow[]; urls: Record<string, string>; cik: number }) {
  const present = STATEMENT_ITEMS.filter((it) => rows.some((r) => r.items[it.id] != null));
  const link = (acc: string | null | undefined) => (acc ? urls[acc] ?? filingUrl(cik, acc) : null);
  return (
    <details className={base.table} data-testid="ratios-numbers">
      <summary>Show the numbers</summary>
      <p className={base.fine}>
        Values as filed with the SEC (XBRL). Each links to its report; hover for the tag it
        comes from or how it was derived.
      </p>
      <div className={styles.scroll}>
        <table className={`${styles.table} num`}>
          <thead>
            <tr>
              <th scope="col" className={styles.name}>Item</th>
              {rows.map((r) => {
                const [head, sub] = periodLabel(r.kind, r.end, r.fiscalYear);
                const [shortHead, shortSub] = shortPeriodLabel(r.kind, r.end, r.fiscalYear);
                const url = link(r.accessionNo);
                return (
                  <th scope="col" key={`${r.kind}-${r.end}`}>
                    <Fit full={head} short={shortHead} />
                    <span className={styles.sub}>
                      {url ? <a href={url} target="_blank" rel="noopener noreferrer">{r.kind === "TTM" ? "10-Q" : "10-K"}</a>
                        : <Fit full={sub} short={shortSub} />}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {present.map((it) => (
              <tr key={it.id} data-testid={`item-${it.id}`}>
                <th scope="row" className={styles.name}>{it.label}</th>
                {rows.map((r) => {
                  const v = r.items[it.id];
                  if (v == null) return <td key={r.end} className={styles.missing}>—</td>;
                  const src = r.sources[it.id];
                  const url = link(src?.accession_no ?? r.accessionNo);
                  const money = formatItem(v, it.id);
                  const text = <Fit full={money} short={money.replace("$", "")} />;
                  return (
                    <td key={r.end} title={sourceText(src)}>
                      {url ? <a href={url} target="_blank" rel="noopener noreferrer">{text}</a> : text}
                      {src?.note && <sup className={styles.flag} aria-label={src.note}>*</sup>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={base.fine}>* An approximation; hover the value for the note.</p>
    </details>
  );
}

function DuPont({ rows }: { rows: RatiosSeries["dupont"] }) {
  const series = (k: 2 | 3 | 4 | 5): [string, number | null][] =>
    rows.map((r) => [`FY${r[1]}`, r[k][1] === "ok" ? r[k][0] : null]);
  return (
    <Shell id="dupont" title="DuPont: where the return on equity comes from">
      <p className={base.lead}>Return on equity = net margin × asset turnover × financial leverage.</p>
      <div className={styles.smalls}>
        <SmallBars title="Net margin" values={series(2)} format="pct" testId="dupont-margin" />
        <SmallBars title="Asset turnover" values={series(3)} format="times" testId="dupont-turnover" />
        <SmallBars title="Financial leverage" values={series(4)} format="times" testId="dupont-leverage" />
        <SmallBars title="Return on equity" values={series(5)} format="pct" testId="dupont-roe" />
      </div>
      <p className={base.fine}>Per fiscal year, from ending balances, so the product is exact.</p>
    </Shell>
  );
}

function Leverage({ rows }: { rows: RatiosSeries["leverage"] }) {
  const last = rows[rows.length - 1];
  let lead: string | null = null;
  if (last && last[2][1] === "ok" && last[3][1] === "ok") {
    const [roe, rwd] = [last[2][0]!, last[3][0]!];
    const actual = `In FY${last[1]} the return on equity (ROE) was ${formatRatioValue(roe, "pct")}.`;
    lead = Math.abs(roe - rwd) < 0.0005
      ? `${actual} We estimate it would have been about the same without debt.`
      : `${actual} Without debt, we estimate it would have been ${formatRatioValue(rwd, "pct")}: `
        + `borrowing ${roe > rwd ? "raised" : "lowered"} it.`;
  }
  const statutory = rows.some((r) => r[5]);
  return (
    <Shell id="leverage" title="Leverage: return on equity with and without debt">
      {lead && <p className={base.lead} data-testid="leverage-sentence">{lead}</p>}
      <LeverageChart rows={rows} />
      <p className={base.fine}>
        The estimate is for the same year. It assumes shareholders&rsquo; money in place of the debt, and
        adds back the interest saved, after tax: (net income + interest × (1 − tax rate)) / (equity +
        interest-bearing debt). Tax rate = income tax / income before taxes
        {statutory ? "; 21% (US federal) in years where that is not usable" : ""}.
      </p>
      <details className={base.table}>
        <summary>Data table</summary>
        <table className="num">
          <thead><tr><th scope="col">Year</th><th scope="col">Actual ROE</th><th scope="col">Estimated without debt</th><th scope="col">Tax rate</th></tr></thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r[0]}>
                <td>FY{r[1]}</td>
                <td>{cellText(r[2], "pct").text}</td>
                <td>{cellText(r[3], "pct").text}</td>
                <td>{formatRatioValue(r[4], "pct")}{r[5] ? " *" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Shell>
  );
}

export function FinancialRatios({ metrics, series, statements, ticker, cik, sector }: {
  metrics: RatiosMetrics | undefined; series: RatiosSeries | undefined;
  statements: { rows: StatementRow[]; urls: Record<string, string> };
  ticker: string; cik: number | null; sector: string | null;
}) {
  const m = metrics;
  if (!m || m.status !== "ok") {
    const text = !m
      ? "Financial ratios are computed nightly and are not available for this stock yet."
      : m.status === "foreign"
        ? "n/a: foreign filers report under IFRS (Form 20-F or 40-F), not in the US GAAP form these ratios use."
        : "n/a: no annual report (10-K) with financial statements in SEC data for this company.";
    return (
      <Shell id="ratios" title="Financial ratios" wide>
        <p className={base.na} data-testid="ratios-na">{text}</p>
      </Shell>
    );
  }
  return (
    <>
      <Shell id="ratios" title="Financial ratios" wide>
        <p className={base.fine}>
          From annual (10-K) and quarterly (10-Q) reports, in USD, using ending balances. Latest
          (TTM) adds up the last four quarters.
        </p>
        {m.stale && (
          <p className={styles.stale} data-testid="ratios-stale">
            The latest annual report was filed on {formatDate(m.latest_annual_filed!)}, more than 15
            months ago: these figures may be out of date.
          </p>
        )}
        <RatioTable m={m} ticker={ticker} sectorName={sector} />
        {(m.notes?.length ?? 0) > 0 && (
          <ul className={styles.notes} data-testid="ratios-notes">
            {m.notes!.map((n) => <li key={n}>{noteText(n)}</li>)}
          </ul>
        )}
        <p className={base.fine}>
          n/a: not available (hover for why). n/m: not meaningful, such as a return on negative
          equity. No ratio is good or bad in itself: it depends on the industry.
        </p>
        {cik != null && statements.rows.length > 0 && <Numbers rows={statements.rows} urls={statements.urls} cik={cik} />}
      </Shell>
      {series && series.dupont.length > 0 && <DuPont rows={series.dupont} />}
      {series && series.leverage.length > 0 && <Leverage rows={series.leverage} />}
    </>
  );
}
