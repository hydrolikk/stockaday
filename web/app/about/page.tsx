import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { RATIO_GROUPS } from "@/lib/ratios";
import styles from "./about.module.css";

export const metadata: Metadata = { title: "How the analytics are calculated" };

function F({ children }: { children: ReactNode }) {
  return <code className={styles.formula}>{children}</code>;
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className={`card section ${styles.body}`} aria-labelledby={id} data-testid={`about-${id}`}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

// The methodology behind the analytics cards: SPEC §6 in plain words, with every formula.
export default function About() {
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className={styles.heading}>How the analytics are calculated</h1>
        <p className={styles.intro}>
          Every number on a stock page is computed nightly from daily closing prices, dividends,
          the S&amp;P 500 index and SEC filings (including the financial statements companies
          file with them). This page gives the exact formulas.
        </p>
        <ul className={styles.toc} aria-label="On this page">
          <li><a href="#notation">Notation</a></li>
          <li><a href="#earnings">Earnings reaction</a></li>
          <li><a href="#volatility">Volatility and beta</a></li>
          <li><a href="#ytd">Year to date vs sector</a></li>
          <li><a href="#drawdown">Drawdown</a></li>
          <li><a href="#volume">Volume spikes</a></li>
          <li><a href="#ratios">Financial ratios</a></li>
        </ul>

        <Section id="notation" title="Notation">
          <ul>
            <li><b>Sessions</b> are New York trading days, taken from the S&amp;P 500&apos;s own
              trading calendar. &ldquo;The last N sessions&rdquo; includes the latest one.</li>
            <li><b>P<sub>t</sub></b> is the closing price on session t, adjusted for splits.</li>
            <li><b>D<sub>t</sub></b> is the cash dividend whose ex-date is t, adjusted for splits
              (0 if none). A dividend whose ex-date has no price is counted on the next session with
              one.</li>
          </ul>
          <h3>Total return</h3>
          <p>Analytics use total return: the price change with dividends reinvested.</p>
          <F>TR₀ = 1,&nbsp;&nbsp; TRₜ = TRₜ₋₁ · (Pₜ + Dₜ) / Pₜ₋₁</F>
          <F>rₜ = TRₜ / TRₜ₋₁ − 1&nbsp;&nbsp;(simple return),&nbsp;&nbsp; ℓₜ = ln(1 + rₜ)&nbsp;&nbsp;(log return)</F>
          <p>
            <b>Mₜ</b> is the S&amp;P 500 close (a price index, without dividends) and r<sup>M</sup>ₜ
            its daily return. When a stock has no price on a session, the returns into and out of
            that session are missing rather than spread over the gap. Standard deviations are
            sample statistics (divided by n − 1).
          </p>
        </Section>

        <Section id="earnings" title="1. Earnings reaction">
          <p>
            Earnings days are 8-K filings (not amendments) that report item 2.02, &ldquo;Results of
            Operations and Financial Condition&rdquo;. A filing is placed on session s: the filing
            day if it was filed before the 4 pm New York close, otherwise the next session.
          </p>
          <F>R = TRₛ / TRₛ₋₁ − 1,&nbsp;&nbsp; Rᴹ = Mₛ / Mₛ₋₁ − 1,&nbsp;&nbsp; AR = R − Rᴹ</F>
          <p>Over the last 12 earnings days with prices (at least 4, otherwise &ldquo;insufficient
            data&rdquo;) the card shows:</p>
          <ul>
            <li>the average of |R| (the typical size of the move) and of R;</li>
            <li>the average abnormal return AR, the move beyond the market&apos;s that day;</li>
            <li>the share of earnings days with R &gt; 0;</li>
            <li>the <b>earnings-day multiple</b>:</li>
          </ul>
          <F>multiple = mean |R| / mean |rₜ|&nbsp;&nbsp; (rₜ over non-earnings sessions of the last 3 years)</F>
          <p>
            The chart draws each earnings day&apos;s R as a bar, with the S&amp;P 500&apos;s move
            that day as a grey dot. Foreign companies file 6-K reports, which have no item codes,
            so the card shows &ldquo;n/a&rdquo; for them.
          </p>
        </Section>

        <Section id="volatility" title="2. Volatility and beta">
          <F>σ_ann = stdev(ℓₜ over the last 252 sessions) · √252</F>
          <p>
            At least 200 daily returns are needed. The S&amp;P 500&apos;s own σ_ann, over the same
            sessions, is shown alongside.
          </p>
          <p>Beta uses the last 252 sessions on which both the stock and the index have a return
            (at least 200):</p>
          <F>β = cov(r, rᴹ) / var(rᴹ),&nbsp;&nbsp; ρ = corr(r, rᴹ),&nbsp;&nbsp; R² = ρ²</F>
          <p>
            R² is the share of the stock&apos;s daily moves that the market explains. A beta of 1
            means the stock moved, on average, as much as the index; below 1, less; below 0,
            against it.
          </p>
          <p className={styles.note}>
            This is a daily-return beta over 1 year, against the price index. Published betas
            from other providers often use 5 years of monthly returns, so their values differ.
          </p>
        </Section>

        <Section id="ytd" title="3. Year to date vs sector">
          <p>Y0 is the last session of the previous calendar year.</p>
          <F>stock YTD = TR_latest / TR_Y0 − 1</F>
          <p>
            It is &ldquo;n/a&rdquo; when the stock started trading after Y0, or when there has been
            no session in the new year yet.
          </p>
          <h3>Sector index</h3>
          <p>An equal-weighted index of every stock in the sector, rebalanced daily:</p>
          <F>Iₜ = Iₜ₋₁ · (1 + mean of rᵢ,ₜ over the constituents on t)</F>
          <ul>
            <li>Constituents on t are the stocks in the sector with prices on t − 1 and t,
              <b> including stocks delisted later</b>. Leaving them out would flatter the sector
              by counting only the survivors.</li>
            <li>A return above 50% in either direction on a day without a split is treated as bad
              data and left out (the job logs it).</li>
            <li>The index starts at 100 on the session before its first return.</li>
          </ul>
          <F>sector YTD = I_latest / I_Y0 − 1,&nbsp;&nbsp; difference = (stock YTD − sector YTD) · 100 pp</F>
          <p>
            The <b>percentile</b> is the share of the other stocks in the sector whose YTD return
            is lower than this stock&apos;s; ties count half. The chart rebases both lines to 100
            at Y0. Sectors come from the company&apos;s SEC industry code (SIC).
          </p>
        </Section>

        <Section id="drawdown" title="4. Drawdown">
          <p>Over the last 5 years of daily data, or since listing if shorter:</p>
          <F>DDₜ = TRₜ / max(TRᵤ for u ≤ t) − 1</F>
          <ul>
            <li><b>Maximum drawdown</b> is the lowest DDₜ, with the date of the peak before it and
              the date of the trough.</li>
            <li><b>Recovery</b> is the first session after the trough when TRₜ is back at the
              peak; otherwise &ldquo;not yet&rdquo;.</li>
            <li><b>Current drawdown</b> is DD on the latest session.</li>
          </ul>
          <p>The underwater chart samples DD on the last session of each week.</p>
        </Section>

        <Section id="volume" title="5. Volume spikes">
          <p>For each of the last 252 sessions, volume is compared with the 60 sessions before it,
            on a log scale because volume is heavily skewed:</p>
          <F>zₜ = (ln Vₜ − mean(ln Vₜ₋₆₀ … ln Vₜ₋₁)) / stdev(ln Vₜ₋₆₀ … ln Vₜ₋₁)</F>
          <ul>
            <li>At least 40 earlier sessions with volume are needed.</li>
            <li>A <b>spike</b> is a session with zₜ ≥ 3.</li>
            <li>A spike is <b>explained</b> when an SEC filing or a news headline is placed on
              session t or t − 1.</li>
          </ul>
          <p>Spikes are listed with their filings and headlines on the stock page and drawn as grey ticks along
            the bottom of the price chart.</p>
        </Section>

        <Section id="ratios" title="6. Financial ratios">
          <p>
            Ratios come from the financial statements US companies file with the SEC in their
            annual (10-K) and quarterly (10-Q) reports, as tagged data (XBRL, US GAAP, in US
            dollars). &ldquo;Show the numbers&rdquo; under the table lists every statement figure
            with a link to its report and the tag it comes from.
          </p>
          <h3>Periods</h3>
          <ul>
            <li><b>FY</b> columns are the company&apos;s last four fiscal years, each from its
              10-K, newest first. When a later report restates a figure, the restated value is
              used.</li>
            <li><b>Latest (TTM)</b> covers the twelve months to the end of the latest 10-Q filed
              after the last 10-K. Income and cash-flow figures add up the last four quarters; the
              fourth quarter, which no 10-Q reports, is the fiscal year less its first three
              quarters. Balance-sheet figures are those at the quarter&apos;s end.</li>
            <li><b>Ending balances</b>: ratios use the balance sheet at the end of the period, not
              an average of the opening and closing balances, and a 365-day year.</li>
          </ul>
          <h3>Formulas</h3>
          {RATIO_GROUPS.map((g) => (
            <div key={g.id}>
              <p><b>{g.label}</b></p>
              <ul>
                {g.ratios.map((r) => (
                  <li key={r.id} id={`ratio-${r.id}`}>{r.label}: <F>{r.formula}</F></li>
                ))}
              </ul>
            </div>
          ))}
          <ul>
            <li><b>Interest-bearing debt</b> is short-term debt (borrowings, commercial paper and
              the current portion of long-term debt) plus long-term debt. Operating leases are not
              included.</li>
            <li><b>Shares outstanding</b> come from the report&apos;s cover page, adjusted for
              any later split. Companies with several share classes show &ldquo;n/a&rdquo; for book
              value per share and price-to-book.</li>
            <li>When a figure is not tagged directly it is derived, for example gross profit =
              revenue − cost of revenue; the numbers table says how.</li>
          </ul>
          <h3>DuPont</h3>
          <F>ROE = net margin × asset turnover × financial leverage = (NI / Revenue) × (Revenue / Assets) × (Assets / Equity)</F>
          <p>With ending balances the product equals ROE exactly.</p>
          <h3>Leverage</h3>
          <p>What the return on equity would be if the company had no debt, its interest paid to
            shareholders instead:</p>
          <F>return without debt = (NI + interest × (1 − τ)) / (equity + interest-bearing debt)</F>
          <p>
            τ is the effective tax rate, income tax / income before taxes, when that is between 0
            and 100%; otherwise the 21% US federal rate. When ROE is above the return without
            debt, borrowing raised the return to shareholders.
          </p>
          <h3>n/a and n/m</h3>
          <ul>
            <li><b>n/a</b> (not available): a figure is not reported, or the ratio does not apply.
              Banks and insurers do not split their balance sheet into current and long-term
              items, so liquidity ratios and the cash conversion cycle are n/a for them. Foreign
              companies file under IFRS and have no ratios.</li>
            <li><b>n/m</b> (not meaningful): the denominator is zero or negative, such as a
              return on negative equity.</li>
            <li>When the latest 10-K was filed more than 15 months ago, the table says so.</li>
          </ul>
          <h3>Sector median</h3>
          <p>
            The median of the latest fiscal year&apos;s value over the companies in the stock&apos;s
            sector (a company with several share classes counts once), when at least 5 have one.
            Its tooltip gives the stock&apos;s percentile in the sector, computed as for the year
            to date. No value is colored as good or bad: what is normal depends on the industry.
          </p>
          <p className={styles.note}>
            Segment figures are not in the SEC&apos;s tagged data, so there are no segment ratios.
            EPS and P/E are in the key statistics.
          </p>
        </Section>

        <Section id="correlation" title="7. Stocks that move alike">
          <p>
            For each stock, the ten stocks whose daily returns moved most like it, and the ten that
            moved most against it, over the last 252 sessions (about a year).
          </p>
          <ul>
            <li><b>Correlation</b> ρ is the Pearson correlation of daily total returns (dividends
              reinvested), over the sessions where both stocks have a return; at least 200 are
              needed. +1: the two always move the same way, in proportion; −1: always opposite;
              0: no linear relation.</li>
            <li><b>All daily moves</b> uses the returns as they are. Most stocks rise and fall with
              the market, so these correlations are mostly positive, and the &ldquo;against&rdquo;
              list often holds the least related stocks rather than true opposites.</li>
            <li><b>With the market taken out</b> first removes the S&amp;P 500&apos;s share of each
              day&apos;s move: e<sub>t</sub> = r<sub>t</sub> − α − β · r<sup>M</sup><sub>t</sub>,
              with α and β fitted over the same year. Correlating what is left finds stocks
              driven by the same thing (an industry, a commodity, interest rates) and stocks
              that move opposite to each other.</li>
            <li>Share classes of one company (BRK.A and BRK.B) are not compared with each other.
              Only listed NYSE stocks in our universe are compared.</li>
          </ul>
          <p>A correlation describes the past year only and says nothing about cause.</p>
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}
