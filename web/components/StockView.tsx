import { AnalyticsSection } from "@/components/AnalyticsSection";
import { EventLinks } from "@/components/EventLinks";
import { KeyStats } from "@/components/KeyStats";
import { PriceChart } from "@/components/PriceChart";
import { StockHeader } from "@/components/StockHeader";
import {
  type Stock, getAnalytics, getFilingEvents, getFundamentals, getKeyStats, getPriceHistory,
} from "@/lib/stocks";

/** The StockPage layout (SPEC §5.3), shared by /stock/[ticker] and the homepage. */
export async function StockView({ stock }: { stock: Stock }) {
  const [stats, history, fundamentals, events, analytics] = await Promise.all([
    getKeyStats(stock.id), getPriceHistory(stock.id), getFundamentals(stock.id),
    getFilingEvents(stock.cik), getAnalytics(stock.id),
  ]);
  const spikes = (analytics?.series.spikes ?? []).map(([d]) => d);
  return (
    <>
      <StockHeader stock={stock} stats={stats} />
      <PriceChart
        ticker={stock.ticker} daily={history.daily} weekly={history.weekly} events={events}
        spikes={spikes}
      />
      <KeyStats stats={stats} fundamentals={fundamentals} sector={stock.sector} />
      <AnalyticsSection
        analytics={analytics} ticker={stock.ticker} events={events} daily={history.daily}
      />
      <EventLinks events={events} asOf={stats.asOf} />
    </>
  );
}
