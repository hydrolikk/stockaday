import type { ReactNode } from "react";
import { AnalyticsSection } from "@/components/AnalyticsSection";
import { Correlations } from "@/components/Correlations";
import { peerIds } from "@/lib/correlation";
import { EventLinks } from "@/components/EventLinks";
import { InsiderTrades } from "@/components/InsiderTrades";
import { KeyStats } from "@/components/KeyStats";
import { PriceChart } from "@/components/PriceChart";
import { RiskOutlook, RiskOutlookLocked } from "@/components/RiskOutlook";
import { SectionMenu } from "@/components/SectionMenu";
import { Sponsor } from "@/components/Sponsor";
import { StockHeader } from "@/components/StockHeader";
import { StockSummary } from "@/components/StockSummary";
import {
  type Stock, getAnalytics, getClassification, getFilingEvents, getFundamentals, getKeyStats,
  getInsiderTrades, getNewsEvents, getPeerNames, getPriceHistory, getScores, getStatements, getSummary,
} from "@/lib/stocks";
import { introLine } from "@/lib/intro";
import type { SponsorCard } from "@/lib/sponsors";

/**
 * The StockPage layout (SPEC §5.3), shared by /stock/[ticker] and the homepage, which puts the
 * vote (SPEC §5.11) under the header and the section menu under that. Members get the watchlist button (SPEC §5.12) in it;
 * visitors without a membership get the sponsored card (SPEC §5.13) under the news, and a
 * locked teaser in place of the risk and outlook section (SPEC §6.7).
 */
export async function StockView({ stock, premium, belowHeader, headerAction, sponsor = null }: {
  stock: Stock; premium: boolean; belowHeader?: ReactNode; headerAction?: ReactNode;
  sponsor?: SponsorCard | null;
}) {
  const [
    stats, history, fundamentals, filings, news, analytics, statements, summary, classification,
    scores, insiders,
  ] = await Promise.all([
    getKeyStats(stock.id), getPriceHistory(stock.id), getFundamentals(stock.id),
    getFilingEvents(stock.cik), getNewsEvents(stock.id),
    getAnalytics(stock.id), getStatements(stock.cik), getSummary(stock.id),
    getClassification(stock.id, stock.cik), premium ? getScores(stock.id) : null,
    getInsiderTrades(stock.cik),
  ]);
  const events = [...filings, ...news];
  const correlation = analytics?.metrics.correlation;
  const peerNames = await getPeerNames(peerIds(correlation));
  const spikes = (analytics?.series.spikes ?? []).map(([d]) => d);
  return (
    <>
      <StockHeader stock={stock} stats={stats} action={headerAction} intro={introLine(summary)} />
      {belowHeader}
      <SectionMenu sections={[
        { id: "chart", label: "Chart" },
        { id: "analytics", label: "Analytics" },
        ...(analytics ? [{ id: "ratios", label: "Financials" }] : []),
        { id: "risk", label: "Risk" },
        ...(correlation ? [{ id: "peers", label: "Peers" }] : []),
        { id: "insiders", label: "Insiders" },
        { id: "news", label: "News" },
      ]} />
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
        analytics={analytics} ticker={stock.ticker} securityName={stock.securityName}
        events={events} daily={history.daily}
        statements={statements} cik={stock.cik} sector={stock.sector}
      />
      {premium ? <RiskOutlook scores={scores} daily={history.daily} /> : <RiskOutlookLocked />}
      <Correlations ticker={stock.ticker} metrics={correlation} names={peerNames} />
      <InsiderTrades
        trades={insiders} cik={stock.cik}
        foreign={fundamentals?.status === "foreign_filer"}
      />
      <EventLinks events={events} securityName={stock.securityName} ticker={stock.ticker} />
      <Sponsor card={sponsor} />
    </>
  );
}
