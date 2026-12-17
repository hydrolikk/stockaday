import Link from "next/link";
import { REPO_URL, isDemo } from "@/lib/demo";
import styles from "./SiteFooter.module.css";

// Attributions and disclaimer (SPEC §2.6).
export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className="container">
        <p className={styles.disclaimer}>
          For informational and educational purposes only. Not investment advice. Data may be
          delayed, incomplete or inaccurate.{" "}
          <Link href="/about">How the analytics are calculated</Link>
        </p>
        <ul className={styles.sources}>
          {isDemo() ? (
            <>
              <li>Demo: every company, price, filing and figure is simulated</li>
              <li>
                <a href={REPO_URL} rel="noopener noreferrer" target="_blank">Source code</a>
              </li>
            </>
          ) : (
            <>
              <li>Price data: Yahoo Finance</li>
              <li>Filings and fundamentals: SEC EDGAR</li>
              <li>News: Finnhub</li>
              <li>Symbol directory: Nasdaq Trader</li>
            </>
          )}
          <li>
            Charts by{" "}
            <a href="https://www.tradingview.com/" rel="noopener noreferrer" target="_blank">
              TradingView Lightweight Charts
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
