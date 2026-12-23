import type { Metadata } from "next";
import Link from "next/link";
import { Contact, LegalPage } from "@/components/LegalPage";
import styles from "@/components/LegalPage.module.css";
import { legalInfo } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Not investment advice",
  description: "Stock A Day is for information and education only. Nothing on it is investment advice.",
  alternates: { canonical: "/disclaimer" },
};

// SPEC §5.8: the plain-words disclaimer every page's footer points to.
export default function Disclaimer() {
  const { operator } = legalInfo();
  return (
    <LegalPage
      title="Not investment advice"
      intro={
        <p className={styles.callout}>
          <strong>Everything on Stock A Day is for information and education only.</strong>{" "}
          Nothing here is a recommendation to buy, sell or hold any security, and nothing here
          takes your situation, goals or risk tolerance into account.
        </p>
      }
    >
      <h2>The stock of the day is a random draw</h2>
      <p>
        Each day&rsquo;s stock is picked at random from the eligible companies listed on the
        NYSE and Nasdaq. Being picked says nothing about whether a company is a good or bad
        investment. We do not rank, rate or favour stocks.
      </p>

      <h2>We are not your adviser</h2>
      <p>
        {operator[0].toUpperCase() + operator.slice(1)} is not a registered investment adviser,
        broker-dealer, financial planner or tax adviser. Using the site does not create an advisory
        or fiduciary relationship. Before you make an investment decision, do your own research and
        consider speaking with a licensed professional.
      </p>

      <h2>The data can be wrong or late</h2>
      <ul>
        <li>Prices are end-of-day closes from third-party sources. They are not real-time and may
          be delayed, incomplete or inaccurate.</li>
        <li>Financial figures come from companies&rsquo; SEC filings, and the ratios and analytics
          are computed by our own programs. The methods are on the{" "}
          <Link href="/about">methodology page</Link>; a mistake in the data or the code is always
          possible.</li>
        <li>News headlines link to other publishers. We do not check or endorse them.</li>
      </ul>

      <h2>AI-written text</h2>
      <p>
        Company summaries and weekly blog articles are drafted by an AI model from prices, filings
        and headlines (the blog also from the model&rsquo;s web searches), and are marked as
        such. AI can misread data or state things that are not true. Treat this text as a
        starting point, never as a fact to trade on.
      </p>

      <h2>Past performance</h2>
      <p>
        Charts, returns, drawdowns and other statistics describe the past. Past performance does not
        predict future results. Investing involves risk, including the loss of the money you invest.
      </p>

      <h2>Our own holdings</h2>
      <p>
        The people behind the site may own shares of companies that appear on it. Picks are random
        and are never chosen to benefit anyone&rsquo;s positions.
      </p>

      <h2>Questions</h2>
      <p>Write to <Contact />.</p>
    </LegalPage>
  );
}
