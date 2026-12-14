import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { EventLinks } from "@/components/EventLinks";
import { KeyStats } from "@/components/KeyStats";
import { PriceChart } from "@/components/PriceChart";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StockHeader } from "@/components/StockHeader";
import { companyName } from "@/lib/names";
import {
  findStock, getFilingEvents, getFundamentals, getKeyStats, getPriceHistory,
} from "@/lib/stocks";

// Data changes once a night; cache each page for an hour (the nightly job will also
// trigger a refresh from milestone 8).
export const revalidate = 3600;

type Props = { params: Promise<{ ticker: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await findStock((await params).ticker);
  if (found.kind !== "found") return { title: "Stock not found" };
  return { title: `${companyName(found.stock.securityName)} (${found.stock.ticker})` };
}

export default async function StockPage({ params }: Props) {
  const raw = (await params).ticker;
  const found = await findStock(raw);
  if (found.kind === "missing") notFound();
  if (found.kind === "redirect") redirect(`/stock/${encodeURIComponent(found.ticker)}`);
  const { stock } = found;
  if (decodeURIComponent(raw) !== stock.ticker) redirect(`/stock/${encodeURIComponent(stock.ticker)}`);

  const [stats, history, fundamentals, events] = await Promise.all([
    getKeyStats(stock.id), getPriceHistory(stock.id), getFundamentals(stock.id),
    getFilingEvents(stock.cik),
  ]);
  return (
    <>
      <SiteHeader />
      <main className="container">
        <StockHeader stock={stock} stats={stats} />
        <PriceChart
          ticker={stock.ticker} daily={history.daily} weekly={history.weekly} events={events}
        />
        <KeyStats stats={stats} fundamentals={fundamentals} sector={stock.sector} />
        <section className="card section" aria-labelledby="analytics-title">
          <h2 id="analytics-title" className="section-title">Analytics</h2>
          <p className="muted" style={{ margin: 0 }}>
            Earnings reactions, volatility and beta, performance against the sector, drawdowns
            and volume spikes arrive in milestone 6.
          </p>
        </section>
        <EventLinks events={events} asOf={stats.asOf} />
      </main>
      <SiteFooter />
    </>
  );
}
