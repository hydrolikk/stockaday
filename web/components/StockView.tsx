import { EventLinks } from "@/components/EventLinks";
import { KeyStats } from "@/components/KeyStats";
import { PriceChart } from "@/components/PriceChart";
import { StockHeader } from "@/components/StockHeader";
import {
  type Stock, getFilingEvents, getFundamentals, getKeyStats, getPriceHistory,
} from "@/lib/stocks";

/** The StockPage layout (SPEC §5.3), shared by /stock/[ticker] and the homepage. */
export async function StockView({ stock }: { stock: Stock }) {
  const [stats, history, fundamentals, events] = await Promise.all([
    getKeyStats(stock.id), getPriceHistory(stock.id), getFundamentals(stock.id),
    getFilingEvents(stock.cik),
  ]);
  return (
    <>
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
    </>
  );
}
