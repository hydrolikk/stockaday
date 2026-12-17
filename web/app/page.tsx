import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StockView } from "@/components/StockView";
import { formatDate } from "@/lib/format";
import { getPick, todayUtc } from "@/lib/picks";
import { getStockById } from "@/lib/stocks";
import { getViewer } from "@/lib/viewer";
import styles from "./home.module.css";

// The pick changes at midnight UTC, so the homepage is rendered per request (it is two small
// queries plus the stock page's own).
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Stock of the day" };

export default async function Home() {
  const date = todayUtc();
  const pick = await getPick(date);
  const stock = pick && (await getStockById(pick.stockId));
  const { premium } = await getViewer();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div
          className={styles.banner}
          data-testid="pick-banner"
          data-pick-method={pick?.method ?? "none"}
          data-pick-stored={String(pick?.stored ?? false)}
          data-ticker={stock?.ticker ?? ""}
        >
          <p className={styles.title}>
            Stock of the day <span aria-hidden="true">—</span>{" "}
            <time dateTime={date}>{formatDate(date)}</time>
          </p>
          <p className={styles.links}>
            {stock && (
              <Link href={`/stock/${encodeURIComponent(stock.ticker)}`}>
                {stock.ticker} page
              </Link>
            )}
            {premium
              ? <Link href="/past-picks">Past picks</Link>
              : <Link href="/pricing">Unlock every stock</Link>}
          </p>
        </div>
        {stock ? (
          <StockView stock={stock} />
        ) : (
          <section className="card section">
            <h1 className="section-title">No stock today</h1>
            <p className="muted" style={{ margin: 0 }}>
              No stock is eligible yet: a stock needs a year of prices first.
              {premium && " Use the search above to open any stock."}
            </p>
          </section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
