import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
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
          the S&amp;P 500 index and SEC filings. This page gives the exact formulas.
        </p>
        <ul className={styles.toc} aria-label="On this page">
          <li><a href="#notation">Notation</a></li>
          <li><a href="#earnings">Earnings reaction</a></li>
          <li><a href="#volatility">Volatility and beta</a></li>
          <li><a href="#ytd">Year to date vs sector</a></li>
          <li><a href="#drawdown">Drawdown</a></li>
          <li><a href="#volume">Volume spikes</a></li>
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
      </main>
      <SiteFooter />
    </>
  );
}
