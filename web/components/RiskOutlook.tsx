import Link from "next/link";
import type { ReactNode } from "react";
import { formatCompact, formatDate, formatPercent } from "@/lib/format";
import {
  BAND_LABEL, F_SIGNALS, FACTOR_PARTS, FACTORS, M_INDICES, REGIME_LABEL, SCORES_ABOUT, type Scores,
  ZONE_LABEL, altmanSentence, beneishSentence, dcfSentence, factorWords, formatFactorValue,
  type Portfolio, betaSentence, peSentence, peUnavailable, garchSentence, movesSentence, paceSentence, portfolioSentence, rate, riskSentence, scoreUnavailable,
} from "@/lib/scores";
import { PageLink } from "./PageLink";
import a from "./AnalyticsSection.module.css";
import { BetaChart, MovesChart, PeChart } from "./RiskCharts";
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

/** Past yearly volatility (x) against past yearly return (y): the five stocks, the mix and the
 * best mixes of the five. Identity is in the labels, not the colors. */
function FrontierChart({ p }: { p: Extract<Portfolio, { rows: unknown }> }) {
  const W = 360, H = 230, L = 46, R = 14, T = 24, B = 34;
  const pts = [
    ...p.rows.map((r) => [r.vol, r.ret]), [p.mix.vol, p.mix.ret], ...p.frontier,
  ];
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const pad = (lo: number, hi: number) => [lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.08];
  const [x0, x1] = pad(0, Math.max(...xs));
  const [y0, y1] = pad(Math.min(0, ...ys), Math.max(...ys));
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const ticks = (lo: number, hi: number) => {
    const step = [0.05, 0.1, 0.2, 0.25, 0.5].find((s) => (hi - lo) / s <= 5) ?? 1;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(4));
    return out;
  };
  const line = p.frontier.map(([v, r], i) => `${i ? "L" : "M"}${X(v).toFixed(1)},${Y(r).toFixed(1)}`)
    .join("");
  const label = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <figure className={styles.frontier}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" data-testid="frontier-chart"
        aria-label={`Past yearly return against volatility: ${p.rows.map((r) =>
          `${r.ticker} ${label(r.ret)} at ${label(r.vol)}`).join(", ")}; the mix `
          + `${label(p.mix.ret)} at ${label(p.mix.vol)}.`}>
        {ticks(y0, y1).map((v) => (
          <g key={`y${v}`}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={v === 0 ? styles.zero : styles.gridline} />
            <text x={L - 6} y={Y(v) + 4} textAnchor="end" className={styles.tick}>{label(v)}</text>
          </g>
        ))}
        {ticks(Math.max(x0, 0), x1).map((v) => (
          <text key={`x${v}`} x={X(v)} y={H - B + 16} textAnchor="middle" className={styles.tick}>
            {label(v)}
          </text>
        ))}
        <text x={4} y={11} className={styles.axis}>Return (yearly)</text>
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" className={styles.axis}>
          Volatility (yearly)
        </text>
        <path d={line} className={styles.curve} />
        {p.rows.map((r, i) => (
          <g key={r.ticker} className={i === 0 ? styles.self : styles.partner}>
            <title>{`${r.ticker}: return ${rate(r.ret)} a year, volatility ${rate(r.vol)}`}</title>
            <circle cx={X(r.vol)} cy={Y(r.ret)} r={i === 0 ? 5.5 : 4.5} />
            {X(r.vol) > W - R - 60
              ? <text x={X(r.vol) - 8} y={Y(r.ret) + 4} textAnchor="end" className={styles.pointLabel}>{r.ticker}</text>
              : <text x={X(r.vol) + 8} y={Y(r.ret) + 4} className={styles.pointLabel}>{r.ticker}</text>}
          </g>
        ))}
        <g className={styles.mix}>
          <title>{`The mix: return ${rate(p.mix.ret)} a year, volatility ${rate(p.mix.vol)}`}</title>
          <rect x={X(p.mix.vol) - 6} y={Y(p.mix.ret) - 6} width={12} height={12} rx={2}
            transform={`rotate(45 ${X(p.mix.vol)} ${Y(p.mix.ret)})`} />
          <text x={X(p.mix.vol) - 10} y={Y(p.mix.ret) + 4} textAnchor="end" className={styles.pointLabel}>
            Mix
          </text>
        </g>
      </svg>
      <figcaption className={styles.legend}>
        <span><i className={styles.keyMix} aria-hidden="true" /> The mix</span>
        <span><i className={styles.keySelf} aria-hidden="true" /> {p.rows[0].ticker}</span>
        <span><i className={styles.keyPartner} aria-hidden="true" /> Partners</span>
        <span><i className={styles.keyCurve} aria-hidden="true" /> Best mixes of the five</span>
      </figcaption>
    </figure>
  );
}

function Balance({ p }: { p: Portfolio | undefined }) {
  if (!p || (p.status !== "ok" && p.status !== "min_variance")) {
    return (
      <p className={a.na}>
        Not enough trading history yet: two years of sessions are needed.
      </p>
    );
  }
  const [stock] = p.rows;
  return (
    <>
      <p className={a.lead} data-testid="portfolio-sentence">{portfolioSentence(p)}</p>
      <div className={styles.balance}>
        <div className={styles.scroll}>
          <table className={styles.trend} data-testid="portfolio-table">
            <thead>
              <tr>
                <th scope="col">Stock</th><th scope="col">Weight</th>
                <th scope="col">Return / yr</th><th scope="col">Volatility</th>
                <th scope="col">Corr. with {stock.ticker}</th>
              </tr>
            </thead>
            <tbody>
              {p.rows.map((r, i) => (
                <tr key={r.ticker}>
                  <td>{i === 0 ? <b>{r.ticker}</b> : <PageLink href={`/stock/${r.ticker}`}>{r.ticker}</PageLink>}</td>
                  <td className="num">{rate(r.weight, 0)}</td>
                  <td className="num">{rate(r.ret)}</td>
                  <td className="num">{rate(r.vol)}</td>
                  <td className="num">{i === 0 ? "—" : r.corr.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Figures items={[
            { label: "Sharpe ratio, the mix", value: p.mix.sharpe.toFixed(2), testId: "mix-sharpe" },
            { label: `Sharpe ratio, ${stock.ticker} alone`, value: p.alone.sharpe.toFixed(2) },
            { label: "Volatility, the mix", value: rate(p.mix.vol) },
            { label: `Volatility, ${stock.ticker} alone`, value: rate(p.alone.vol) },
          ]} />
        </div>
        <FrontierChart p={p} />
      </div>
      <p className={a.fine} data-testid="portfolio-caveat">
        Past results, with hindsight: the weights were chosen on the same {Math.round(p.obs / 252)}{" "}
        years they are measured on, so the mix looks better than it would have in real time. Drawn
        from the {p.pool} largest stocks we follow; {stock.ticker} keeps at least 20% and no
        other stock gets more than 40%. Sharpe ratio: return above {rate(p.risk_free)} cash,
        divided by volatility. This is not a recommendation to buy or sell any of these stocks.
      </p>
    </>
  );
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
        <li>Bad-day losses, the volatility regime and today&apos;s volatility (GARCH)</li>
        <li>The stock&apos;s beta over time and the shape of its daily moves</li>
        <li>Value, quality, momentum and low-volatility percentiles</li>
        <li>The growth the price implies (reverse DCF) and the multi-year trend</li>
        <li>Stocks that would have balanced it (a Markowitz optimizer)</li>
      </ul>
      <p className={styles.unlock}>
        <PageLink href="/pricing" className={styles.primary}>Unlock with a membership</PageLink>
      </p>
    </section>
  );
}

export function RiskOutlook({ scores }: { scores: Scores | null }) {
  if (!scores) {
    return (
      <section className="open-section" aria-labelledby="risk-title" data-testid="risk">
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
  const g = s.garch, bp = s.beta_path, mv = s.moves;
  const cagr = t.status === "ok" ? t.cagr : null;
  return (
    <section className="open-section" aria-labelledby="risk-title" data-testid="risk"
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
              {garchSentence(g) && (
                <p className={a.lead} data-testid="garch-sentence">{garchSentence(g)}</p>
              )}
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

        <Card id="beta_path" title="Market sensitivity over time" wide>
          {bp?.status === "ok" ? (
            <>
              <p className={a.lead} data-testid="beta-path-sentence">{betaSentence(bp)}</p>
              <BetaChart b={bp} />
              <p className={a.fine}>
                Beta 1 means the stock moved as much as the S&amp;P 500; 2, twice as much; 0.5,
                half. Each point uses only the returns known on that date (a Kalman filter), so
                the line shows how the stock&apos;s link to the market changed.
              </p>
            </>
          ) : <p className={a.na}>Not enough trading history yet: two years of sessions are needed.</p>}
        </Card>

        <Card id="moves" title="Daily moves" wide>
          {mv?.status === "ok" ? (
            <>
              <p className={a.lead} data-testid="moves-sentence">{movesSentence(mv)}</p>
              <MovesChart m={mv} />
              <Figures items={[
                { label: "Typical day (standard deviation)", value: rate(mv.sd, 2) },
                { label: "Skew", value: mv.skew.toFixed(2), testId: "moves-skew" },
                { label: "Excess kurtosis", value: mv.kurtosis.toFixed(2), testId: "moves-kurtosis" },
                { label: "Days beyond 3 SD", value: String(mv.big_days), testId: "moves-big" },
                { label: "A normal curve expects", value: mv.big_expected.toFixed(1) },
              ]} />
              <div className={styles.days}>
                <div>
                  <h4>Worst days</h4>
                  <ol>{mv.worst.map(([day, v]) => <li key={day}><span className="num">{formatPercent(v, 1)}</span> on {formatDate(day)}</li>)}</ol>
                </div>
                <div>
                  <h4>Best days</h4>
                  <ol>{mv.best.map(([day, v]) => <li key={day}><span className="num">{formatPercent(v, 1)}</span> on {formatDate(day)}</li>)}</ol>
                </div>
              </div>
              <p className={a.fine}>
                Skew below 0 means the big moves were more often down; excess kurtosis above 0
                means more very calm and very wild days than a bell curve. Most stocks have fat
                tails: a model that assumes a normal curve understates the risk of a big day.
              </p>
            </>
          ) : <p className={a.na}>Not enough trading history yet: two years of sessions are needed.</p>}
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

        <Card id="pe_history" title="P/E against its history" wide>
          {peSentence(s.pe_history ?? { status: "missing" }) ? (
            <>
              <p className={a.lead} data-testid="pe-sentence">{peSentence(s.pe_history!)}</p>
              <PeChart p={s.pe_history!} />
              <p className={a.fine}>
                Price over the last four reported quarters of {s.pe_history!.basis ?? "diluted"} earnings
                per share, each quarter counted from when it was reported. A P/E above its usual
                range means investors pay more for each dollar of earnings than they used to: they
                may expect faster growth, or earnings may have dipped. Not a valuation call.
              </p>
            </>
          ) : <p className={a.na} data-testid="pe-na">{peUnavailable(s.pe_history)}</p>}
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

        <Card id="portfolio" title="Stocks that would have balanced it" wide>
          <Balance p={s.portfolio} />
        </Card>
      </div>
    </section>
  );
}
