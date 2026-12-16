import { AnalyticsSection } from "@/components/AnalyticsSection";
import { EventLinks } from "@/components/EventLinks";
import { KeyStats } from "@/components/KeyStats";
import { PriceChart } from "@/components/PriceChart";
import { StockHeader } from "@/components/StockHeader";
import { StockSummary } from "@/components/StockSummary";
import {
  type Stock, getAnalytics, getFilingEvents, getFundamentals, getKeyStats, getNewsEvents,
  getNewsFrom, getPriceHistory, getStatements, getSummary,
} from "@/lib/stocks";

/** The StockPage layout (SPEC §5.3), shared by /stock/[ticker] and the homepage. */
export async function StockView({ stock }: { stock: Stock }) {
  const [stats, history, fundamentals, filings, news, newsFrom, analytics, statements, summary] =
    await Promise.all([
      getKeyStats(stock.id), getPriceHistory(stock.id), getFundamentals(stock.id),
      getFilingEvents(stock.cik), getNewsEvents(stock.id), getNewsFrom(stock.id),
      getAnalytics(stock.id), getStatements(stock.cik), getSummary(stock.id),
    ]);
  const events = [...filings, ...news];
  const spikes = (analytics?.series.spikes ?? []).map(([d]) => d);
  return (
    <>
      <StockHeader stock={stock} stats={stats} />
      <PriceChart
        ticker={stock.ticker} daily={history.daily} weekly={history.weekly} events={events}
        spikes={spikes} newsFrom={newsFrom}
      />
      {summary && <StockSummary summary={summary} />}
      <KeyStats stats={stats} fundamentals={fundamentals} sector={stock.sector} />
      <AnalyticsSection
        analytics={analytics} ticker={stock.ticker} events={events} daily={history.daily}
        statements={statements} cik={stock.cik} sector={stock.sector}
      />
      <EventLinks events={events} />
    </>
  );
}
