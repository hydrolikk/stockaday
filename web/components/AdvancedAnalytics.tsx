import type { ReactNode } from "react";
import {
  FF_FACTORS, calmarSentence, exposureWords, famaFrenchSentence, likelyRange, ratio, sortinoSentence,
} from "@/lib/advanced";
import { formatDate, formatPercent } from "@/lib/format";
import { type Calmar, type FamaFrench, type ScoresDoc, type Sortino, rate } from "@/lib/scores";
import { Card } from "./RiskCard";
import styles from "./AdvancedAnalytics.module.css";
import a from "./AnalyticsSection.module.css";
import r from "./RiskOutlook.module.css";

// Advanced analytics (SPEC §6.7): three professional tools at the end of "Risk and outlook", folded
// until the reader opens them. Each card says what the tool does, then what it says of this stock.

export const FRENCH_LIBRARY =
  "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html";

function Does({ children }: { children: ReactNode }) {
  return <p className={styles.text}><b>What it does.</b> {children}</p>;
}

function Means({ children, testId }: { children: ReactNode; testId: string }) {
  return <p className={styles.text} data-testid={testId}><b>What it means here.</b> {children}</p>;
}

/** The stock beside the S&P 500; the first row is the ratio itself. */
function Beside({ rows, testId }: { rows: [label: string, stock: string, index: string][]; testId: string }) {
  return (
    <div className={r.scroll}>
      <table className={`${r.trend} ${styles.beside}`} data-testid={testId}>
        <thead>
          <tr>
            <th scope="col"><span className="visually-hidden">Figure</span></th>
            <th scope="col">This stock</th><th scope="col">S&amp;P 500</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, stock, index]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td className="num">{stock}</td><td className="num">{index}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Missing({ s, factors }: { s: { status: string } | undefined; factors?: boolean }) {
  return (
    <p className={a.na}>
      {factors && s?.status !== "insufficient" ? "Not available: the factor returns have not arrived yet."
        : "Not enough trading history yet: two years of sessions are needed."}
    </p>
  );
}

function SortinoCard({ s }: { s: Sortino | undefined }) {
  return (
    <Card id="sortino" title="Sortino ratio" level="h4">
      <Does>
        It divides what the stock earned above cash by the size of its falls. Rises are left out, so a
        stock is not called risky for jumping up. The better-known Sharpe ratio counts every swing,
        up or down. Higher is better; below 0, cash did better.
      </Does>
      {s?.status === "ok" ? (
        <>
          <Means testId="sortino-sentence">{sortinoSentence(s)}</Means>
          <Beside testId="sortino-table" rows={[
            ["Sortino ratio", ratio(s.stock.sortino), ratio(s.market?.sortino)],
            ["Sharpe ratio", ratio(s.stock.sharpe), ratio(s.market?.sharpe)],
            ["Return per year", rate(s.stock.ret), rate(s.market?.ret)],
            ["Downside swings per year", rate(s.stock.downside), rate(s.market?.downside)],
          ]} />
        </>
      ) : <Missing s={s} />}
    </Card>
  );
}

function CalmarCard({ c }: { c: Calmar | undefined }) {
  const day = (iso: string | null | undefined, none: string) => (iso ? formatDate(iso) : none);
  return (
    <Card id="calmar" title="Calmar ratio" level="h4">
      <Does>
        It divides the stock&apos;s yearly gain by its worst drop: what someone lost by buying at the
        top and selling at the bottom. It asks whether the gains were worth the worst stretch. Higher
        is better; below 0, the stock lost money.
      </Does>
      {c?.status === "ok" ? (
        <>
          <Means testId="calmar-sentence">{calmarSentence(c)}</Means>
          <Beside testId="calmar-table" rows={[
            ["Calmar ratio", ratio(c.stock.calmar), ratio(c.market?.calmar)],
            ["Compound gain per year", rate(c.stock.cagr), rate(c.market?.cagr)],
            ["Worst drop", formatPercent(c.stock.drop, 1), formatPercent(c.market?.drop, 1)],
            ["Back at its old high", day(c.stock.back, "Not yet"), day(c.market?.back, c.market ? "Not yet" : "—")],
          ]} />
        </>
      ) : <Missing s={c} />}
    </Card>
  );
}

const SCALE = 2; // the bars run from −2 to +2; an exposure beyond stops at the edge
const place = (v: number) => (Math.min(SCALE, Math.max(-SCALE, v)) + SCALE) / (2 * SCALE) * 100;

function FamaFrenchCard({ f }: { f: FamaFrench | undefined }) {
  return (
    <Card id="fama_french" title="Fama-French five factors" level="h4" wide>
      <Does>
        Stocks of the same kind tend to move together. Eugene Fama (Nobel Prize in economics, 2013)
        and Kenneth French describe those kinds with five factors. This compares the stock&apos;s daily
        moves with each one, to show which kind it has moved like. Professionals use it to tell a
        company&apos;s own story from a wave that lifted every stock like it. The factor profile above
        ranks the company&apos;s own figures; here, only the way the price moved counts.
      </Does>
      {f?.status === "ok" ? (
        <>
          <Means testId="fama-french-sentence">{famaFrenchSentence(f)}</Means>
          <ul className={`${r.factors} ${styles.exposures}`}>
            {FF_FACTORS.map(([k, label, help]) => {
              const x = f.exposures[k];
              const [lo, hi] = likelyRange(x);
              return (
                <li key={k} data-testid={`exposure-${k}`}>
                  <div className={r.factorHead}>
                    <span><b>{label}</b> <span className={r.help}>{help}</span></span>
                    <span>{exposureWords(k, x)} · <span className="num">{ratio(x[0])}</span></span>
                  </div>
                  <div className={styles.scale} aria-hidden="true">
                    <span className={styles.zero} />
                    <span className={styles.band}
                      style={{ left: `${place(lo)}%`, right: `${100 - place(hi)}%` }} />
                    <span className={styles.dot} style={{ left: `${place(x[0])}%` }} />
                  </div>
                  <p className={r.parts}>
                    <span>Likely between <span className="num">{ratio(lo)}</span> and{" "}
                      <span className="num">{ratio(hi)}</span>
                      {k === "market" && x[0] > 0 && (
                        <>: when the market moved 1%, the stock tended to move{" "}
                          <span className="num">{x[0].toFixed(2)}%</span></>
                      )}</span>
                  </p>
                </li>
              );
            })}
          </ul>
          <p className={a.fine}>
            The dot is the estimate and the bar where it likely lies (95%), on a scale from −2 to 2
            with 0 in the middle. A bar that touches 0 means no clear link.
          </p>
          <p className={a.fine}>
            {formatDate(f.start)} to {formatDate(f.end)}: the factors are published some weeks late. Our
            calculation, from the{" "}
            <a href={FRENCH_LIBRARY} rel="noopener noreferrer" target="_blank">
              Kenneth R. French Data Library
            </a>.
          </p>
        </>
      ) : <Missing s={f} factors />}
    </Card>
  );
}

export function AdvancedAnalytics({ s }: { s: ScoresDoc }) {
  if (!s.sortino && !s.calmar && !s.fama_french) return null; // scores from before these existed
  return (
    <details className={styles.fold} data-testid="advanced">
      <summary>
        <h3 className={styles.title}>Advanced analytics</h3>
        <span className={styles.what}>
          Sortino, Calmar and Fama-French: three tools professionals use, explained in plain words.
        </span>
      </summary>
      <p className={styles.intro}>
        All three look at the last three years, or as far back as the stock goes. The stock&apos;s
        dividends are counted; the S&amp;P 500&apos;s are not, and its figures would be slightly higher
        with them. They describe what happened, not what comes next.
      </p>
      <div className={a.grid}>
        <SortinoCard s={s.sortino} />
        <CalmarCard c={s.calmar} />
        <FamaFrenchCard f={s.fama_french} />
      </div>
    </details>
  );
}
