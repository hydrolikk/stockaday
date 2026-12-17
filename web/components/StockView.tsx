import { AnalyticsSection } from "@/components/AnalyticsSection";
import { Correlations } from "@/components/Correlations";
import { peerIds } from "@/lib/correlation";
import { EventLinks } from "@/components/EventLinks";
import { KeyStats } from "@/components/KeyStats";
import { PriceChart } from "@/components/PriceChart";
import { StockHeader } from "@/components/StockHeader";
import { StockSummary } from "@/components/StockSummary";
import {
  type Stock, getAnalytics, getClassification, getFilingEvents, getFundamentals, getKeyStats,
  getNewsEvents, getPeerNames, getPriceHistory, getStatements, getSummary,
} from "@/lib/stocks";

/** The StockPage layout (SPEC §5.3), shared by /stock/[ticker] and the homepage. */
export async function StockView({ stock }: { stock: Stock }) {
  const [
    stats, history, fundamentals, filings, news, analytics, statements, summary, classification,
  ] = await Promise.all([
    getKeyStats(stock.id), getPriceHistory(stock.id), getFundamentals(stock.id),
    getFilingEvents(stock.cik), getNewsEvents(stock.id),
    getAnalytics(stock.id), getStatements(stock.cik), getSummary(stock.id),
    getClassification(stock.id, stock.cik),
  ]);
  const events = [...filings, ...news];
  const correlation = analytics?.metrics.correlation;
  const peerNames = await getPeerNames(peerIds(correlation));
  const spikes = (analytics?.series.spikes ?? []).map(([d]) => d);
  return (
    <>
      <StockHeader stock={stock} stats={stats} />
      <PriceChart
        ticker={stock.ticker} daily={history.daily} weekly={history.weekly} events={events}
        spikes={spikes}
      />
      {summary && <StockSummary summary={summary} />}
      <KeyStats
        stats={stats} fundamentals={fundamentals} sector={stock.sector}
        classification={classification}
      />
      <AnalyticsSection
        analytics={analytics} ticker={stock.ticker} events={events} daily={history.daily}
        statements={statements} cik={stock.cik} sector={stock.sector}
      />
      <Correlations ticker={stock.ticker} metrics={correlation} names={peerNames} />
      <EventLinks events={events} />
    </>
  );
}
