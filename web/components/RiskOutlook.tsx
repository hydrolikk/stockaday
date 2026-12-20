import Link from "next/link";
import type { ReactNode } from "react";
import { formatCompact, formatDate, formatPercent } from "@/lib/format";
import {
  BAND_LABEL, F_SIGNALS, FACTOR_PARTS, FACTORS, M_INDICES, REGIME_LABEL, SCORES_ABOUT, type Scores,
  ZONE_LABEL, altmanSentence, beneishSentence, dcfSentence, factorWords, formatFactorValue,
  paceSentence, rate, riskSentence, scoreUnavailable,
} from "@/lib/scores";
import a from "./AnalyticsSection.module.css";
import styles from "./RiskOutlook.module.css";

function Card({ id, title, children, wide }: {
  id: keyof typeof SCORES_ABOUT; title: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <article className={`${a.card} ${wide ? a.wide : ""}`} aria-labelledby={`r-${id}`}
      data-testid={`risk-${id}`}>
      <h3 id={`r-${id}`} className={a.cardTitle}>{title}</h3>
      {children}
      <p className={a.how}><Link href={SCORES_ABOUT[id]}>How is this calculated?</Link></p>
    </article>
  );
}

function Figures({ items }: { items: { label: string; value: string; testId?: string }[] }) {
  return (
    <dl className={a.figures}>
      {items.map((it) => (
        <div key={it.label}>
          <dt>{it.label}</dt>
          <dd className="num" data-testid={it.testId}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Na({ s }: { s: { status: string } | undefined }) {
  const text = scoreUnavailable(s);
  return text ? <p className={a.na}>{text}</p> : null;
}

function Badge({ tone, children, testId }: {
  tone: "good" | "mid" | "bad"; children: ReactNode; testId?: string;
}) {
  return <span className={`${styles.badge} ${styles[tone]}`} data-testid={testId}>{children}</span>;
}

function Title() {
  return (
    <h2 id="risk-title" className="section-title">
      Risk and outlook <span className={styles.members}>Members</span>
    </h2>
  );
}

/** What a visitor without a membership sees in place of the section (SPEC §6.7). */
export function RiskOutlookLocked() {
  return (
    <section className={`card section ${styles.locked}`} aria-labelledby="risk-title"
      data-testid="risk-locked">
      <Title />
      <ul className={styles.teaser}>
        <li>Bankruptcy risk (Altman Z-score)</li>
        <li>Financial strength (Piotroski F-score, 9 tests)</li>
        <li>Earnings-quality check (Beneish M-score)</li>
        <li>Bad-day losses and the volatility regime</li>
        <li>Value, quality, momentum and low-volatility percentiles</li>
        <li>The growth the price implies (reverse DCF) and the multi-year trend</li>
      </ul>
      <p className={styles.unlock}>
        <Link href="/pricing" className={styles.primary}>Unlock with a membership</Link>
      </p>
    </section>
  );
}

export function RiskOutlook({ scores }: { scores: Scores | null }) {
  if (!scores) {
    return (
      <section className="card section" aria-labelledby="risk-title" data-testid="risk">
        <Title />
        <p className="muted" style={{ margin: 0 }} data-testid="risk-missing">
          The risk and outlook scores are computed every Sunday and are not available for this
          stock yet.
        </p>
      </section>
    );
  }
  const s = scores.scores;
  const { altman: z, piotroski: f, beneish: m, risk: r, dcf: d, trend: t } = s;
  const cagr = t.status === "ok" ? t.cagr : null;
  return (
    <section className="card section" aria-labelledby="risk-title" data-testid="risk"
      data-as-of={scores.asOf}>
      <Title />
      <p className={a.asOf}>
        Prices up to {formatDate(scores.asOf)}
        {s.period && <>; latest annual report: fiscal {s.period.fy0}</>}. Updated every Sunday.
        These are measurements of the past and of what today&apos;s price implies, not
        recommendations or forecasts.
      </p>
      <div className={a.grid}>
        <Card id="altman" title="Bankruptcy risk">
          {z.status === "ok" ? (
            <>
              <p className={a.lead}>
                <Badge tone={z.zone === "safe" ? "good" : z.zone === "grey" ? "mid" : "bad"}
                  testId="altman-zone">{ZONE_LABEL[z.zone]}</Badge>
              </p>
              <p className={a.lead} data-testid="altman-sentence">{altmanSentence(z)}</p>
              <p className={a.fine}>
                {z.model === "z" ? "Altman Z-score for manufacturers (1968)."
                  : "Altman Z″-score for non-manufacturers (1995)."} From the latest annual report.
              </p>
            </>
          ) : <Na s={z} />}
        </Card>

        <Card id="piotroski" title="Financial strength">
          {f.status === "ok" ? (
            <>
              <p className={a.lead}>
                <Badge tone={f.band === "strong" ? "good" : f.band === "middle" ? "mid" : "bad"}
                  testId="piotroski-score">{f.score} / 9 · {BAND_LABEL[f.band]}</Badge>
              </p>
              <ul className={styles.checks}>
                {F_SIGNALS.map(([k, label]) => (
                  <li key={k} className={f.signals[k] ? styles.pass : styles.fail}>
                    <span aria-hidden="true">{f.signals[k] ? "✓" : "✗"}</span>
                    <span className="visually-hidden">{f.signals[k] ? "Passed: " : "Failed: "}</span>
                    {label}
                  </li>
                ))}
              </ul>
            </>
          ) : <Na s={f} />}
        </Card>

        <Card id="beneish" title="Earnings quality">
          {m.status === "ok" ? (
            <>
              <p className={a.lead}>
                <Badge tone={m.flag ? "bad" : "good"} testId="beneish-flag">
                  {m.flag ? "Worth a closer look" : "No warning sign"}
                </Badge>
              </p>
              <p className={a.lead}>{beneishSentence(m)}</p>
              <details className={a.table}>
                <summary>The eight indices</summary>
                <table>
                  <thead><tr><th scope="col">Index</th><th scope="col">Value</th></tr></thead>
                  <tbody>
                    {M_INDICES.map(([k, label]) => (
                      <tr key={k}>
                        <td>{label}</td>
                        <td className="num">
                          {m.indices[k].toFixed(2)}{m.neutral.includes(k) ? " (not reported)" : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : <Na s={m} />}
        </Card>

        <Card id="risk" title="Bad days">
          {r.status === "ok" ? (
            <>
              <p className={a.lead} data-testid="risk-sentence">{riskSentence(r)}</p>
              <Figures items={[
                { label: "1-day loss, 1 in 20 (VaR 95%)", value: formatPercent(r.var95, 1), testId: "var95" },
                { label: "Average loss beyond it (CVaR)", value: formatPercent(r.cvar95, 1) },
                { label: "Worst day", value: formatPercent(r.worst_day, 1) },
                { label: "Downside deviation (yearly)", value: rate(r.downside) },
                { label: "Volatility, last 3 months", value: rate(r.sigma_3m) },
                { label: "Regime", value: REGIME_LABEL[r.regime], testId: "regime" },
              ]} />
              <p className={a.fine}>
                Regime compares the last 3 months&apos; volatility with the last year&apos;s
                ({r.regime_ratio.toFixed(2)}×).
              </p>
            </>
          ) : <Na s={r} />}
        </Card>

        <Card id="factors" title="Factor profile" wide>
          <p className={a.lead}>
            Where the stock ranks among the stocks we follow, from 0 (least) to 100 (most).
          </p>
          <ul className={styles.factors}>
            {FACTORS.map(([k, label, help]) => {
              const x = s.factors?.[k];
              return (
                <li key={k} data-testid={`factor-${k}`}>
                  <div className={styles.factorHead}>
                    <span><b>{label}</b> <span className={styles.help}>{help}</span></span>
                    <span className="num">
                      {x?.status === "ok" ? `${Math.round(x.pct)} · ${factorWords(x.pct)}` : "—"}
                    </span>
                  </div>
                  <div className={styles.track} aria-hidden="true">
                    {x?.status === "ok" && <div className={styles.fill} style={{ width: `${x.pct}%` }} />}
                  </div>
                  {x?.status === "ok" && (
                    <p className={styles.parts}>
                      {Object.entries(x.parts).map(([p, v]) => (
                        <span key={p}>
                          {FACTOR_PARTS[p] ?? p}: <span className="num">{formatFactorValue(p, v.value)}</span>
                          {" "}({Math.round(v.pct)})
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className={a.fine}>
            Factors describe the stock&apos;s character, not where it is headed. Value, quality and
            momentum come from Fama-French, Novy-Marx and Jegadeesh-Titman.
          </p>
        </Card>

        <Card id="dcf" title="What the price implies">
          {"implied_growth" in d && d.implied_growth != null ? (
            <>
              <p className={a.lead} data-testid="dcf-sentence">{dcfSentence(d, cagr)}</p>
              <Figures items={[
                { label: "Free cash flow, last 12 months", value: formatCompact(d.fcf) },
                { label: "Enterprise value", value: formatCompact(d.ev) },
                { label: "Discount rate", value: rate(d.discount_rate) },
              ]} />
              <p className={a.fine}>
                Discount rate: {rate(d.risk_free)} risk-free plus beta × {rate(d.equity_premium)}.
                A higher rate than you expect means the market asks for less growth, and the
                reverse.
              </p>
            </>
          ) : <Na s={d} />}
        </Card>

        <Card id="trend" title="Trend">
          {t.status === "ok" ? (
            <>
              {paceSentence(t) && <p className={a.lead}>{paceSentence(t)}</p>}
              <div className={styles.scroll}>
                <table className={styles.trend} data-testid="trend-table">
                  <thead>
                    <tr>
                      <th scope="col">Fiscal year</th><th scope="col">Revenue</th>
                      <th scope="col">Growth</th><th scope="col">Op. margin</th>
                      <th scope="col">Free cash flow</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.years.map((y) => (
                      <tr key={y.fy}>
                        <td>{y.fy}</td>
                        <td className="num">{formatCompact(y.revenue)}</td>
                        <td className="num">{formatPercent(y.growth, 1)}</td>
                        <td className="num">{rate(y.op_margin)}</td>
                        <td className="num">{formatCompact(y.fcf)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {cagr != null && <p className={a.fine}>Compound revenue growth: {rate(cagr)} a year.</p>}
            </>
          ) : <Na s={t} />}
        </Card>
      </div>
    </section>
  );
}
