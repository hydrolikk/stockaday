import "server-only";
import { sql } from "@/lib/db";
import type { Analytics, AnalyticsMetrics, AnalyticsSeries } from "@/lib/analytics";
import type { ChartEvent } from "@/lib/events";
import type { Fundamentals, FundamentalsStatus } from "@/lib/fundamentals";
import type { Point } from "@/lib/ranges";
import type { ItemSource, StatementRow } from "@/lib/ratios";
import type { InsiderTrade } from "@/lib/insiders";
import type { Scores, ScoresDoc } from "@/lib/scores";

export interface Stock {
  id: number;
  ticker: string;
  securityName: string;
  exchange: string; // NYSE or Nasdaq
  sector: string | null;
  cik: number | null;
  isActive: boolean;
  delistedOn: string | null;
}

export type StockLookup =
  | { kind: "found"; stock: Stock }
  | { kind: "redirect"; ticker: string }
  | { kind: "missing" };

interface StockRow {
  security_id: number; ticker: string; name: string; sector: string | null;
  cik: number | null; is_active: boolean; delisted_on: string | null;
  exchange: string | null; // through to_jsonb: the column arrives with migration 0032
}

const toStock = (r: StockRow): Stock => ({
  id: r.security_id, ticker: r.ticker, securityName: r.name, sector: r.sector,
  cik: r.cik, isActive: r.is_active, delistedOn: r.delisted_on, exchange: r.exchange ?? "NYSE",
});

/** Active ticker first; then a delisted one; then a former ticker of a renamed stock. */
export async function findStock(raw: string): Promise<StockLookup> {
  const ticker = decodeURIComponent(raw).trim().toUpperCase();
  if (!/^[A-Z0-9.^-]{1,12}$/.test(ticker)) return { kind: "missing" };
  const rows = await sql<StockRow[]>`
    SELECT security_id, ticker, name, sector, cik, is_active, delisted_on::text,
           to_jsonb(securities)->>'exchange' AS exchange
    FROM securities WHERE ticker = ${ticker}
    ORDER BY is_active DESC, delisted_on DESC NULLS FIRST LIMIT 1`;
  if (rows.length) return { kind: "found", stock: toStock(rows[0]) };
  const renamed = await sql<{ ticker: string }[]>`
    SELECT s.ticker FROM ticker_history h JOIN securities s USING (security_id)
    WHERE h.ticker = ${ticker} AND s.ticker <> ${ticker}
    ORDER BY h.valid_from DESC LIMIT 1`;
  return renamed.length ? { kind: "redirect", ticker: renamed[0].ticker } : { kind: "missing" };
}

export async function getStockById(id: number): Promise<Stock | null> {
  const rows = await sql<StockRow[]>`
    SELECT security_id, ticker, name, sector, cik, is_active, delisted_on::text,
           to_jsonb(securities)->>'exchange' AS exchange
    FROM securities WHERE security_id = ${id}`;
  return rows.length ? toStock(rows[0]) : null;
}

export interface PriceHistory {
  daily: Point[];
  weekly: Point[]; // full history: stored weekly bars + recent daily bars rolled up to weeks
}

export async function getPriceHistory(id: number): Promise<PriceHistory> {
  type Row = { d: string; c: number; v: number; o: number; h: number; l: number };
  const daily = await sql<Row[]>`
    SELECT session_date::text AS d, close AS c, volume::float8 AS v, open AS o, high AS h, low AS l
    FROM daily_prices WHERE security_id = ${id} ORDER BY session_date`;
  const weekly = await sql<Row[]>`
    SELECT week_end::text AS d, close AS c, volume::float8 AS v, open AS o, high AS h, low AS l
    FROM weekly_prices WHERE security_id = ${id}
    UNION ALL
    SELECT max(session_date)::text, (array_agg(close ORDER BY session_date DESC))[1],
           sum(volume)::float8, (array_agg(open ORDER BY session_date))[1], max(high), min(low)
    FROM daily_prices WHERE security_id = ${id}
    GROUP BY date_trunc('week', session_date)
    ORDER BY 1`;
  const round = (v: number) => Math.round(v * 10000) / 10000; // float4 noise
  const point = (r: Row): Point => [r.d, round(r.c), r.v, round(r.o), round(r.h), round(r.l)];
  return { daily: daily.map(point), weekly: weekly.map(point) };
}

export interface KeyStats {
  asOf: string | null;
  lastClose: number | null;
  change1d: number | null;
  latestVolume: number | null;
  avgVolume3m: number | null;
  high52w: number | null;
  low52w: number | null;
}

/** The close a vote on `pickDate` is scored against (SPEC §5.11): the last one before that day. */
export async function getCloseBefore(id: number, pickDate: string): Promise<{ date: string; close: number } | null> {
  const rows = await sql<{ date: string; close: number }[]>`
    SELECT session_date::text AS date, close FROM daily_prices
    WHERE security_id = ${id} AND session_date < ${pickDate}::date AND close IS NOT NULL
    ORDER BY session_date DESC LIMIT 1`;
  return rows[0] ? { date: rows[0].date, close: Number(rows[0].close) } : null;
}

/** SPEC §6.2: the price-based figures, computed live (market cap and P/E: getFundamentals). */
export async function getKeyStats(id: number): Promise<KeyStats> {
  const rows = await sql<{
    as_of: string | null; last_close: number | null; prev_close: number | null;
    latest_volume: string | null; avg_volume: string | null;
    high_52w: number | null; low_52w: number | null;
  }[]>`
    WITH recent AS (
      SELECT session_date, close, volume, high, low,
             row_number() OVER (ORDER BY session_date DESC) AS rn
      FROM daily_prices WHERE security_id = ${id}
    ), latest AS (SELECT * FROM recent WHERE rn = 1)
    SELECT (SELECT session_date::text FROM latest) AS as_of,
           (SELECT close FROM latest) AS last_close,
           (SELECT close FROM recent WHERE rn = 2) AS prev_close,
           (SELECT volume FROM latest) AS latest_volume,
           (SELECT round(avg(volume)) FROM recent WHERE rn <= 63) AS avg_volume,
           (SELECT max(high) FROM recent WHERE session_date > (SELECT session_date FROM latest) - 365) AS high_52w,
           (SELECT min(low) FROM recent WHERE session_date > (SELECT session_date FROM latest) - 365) AS low_52w`;
  const r = rows[0];
  const num = (v: string | number | null) => (v == null ? null : Number(v));
  return {
    asOf: r.as_of,
    lastClose: r.last_close,
    change1d: r.last_close != null && r.prev_close ? r.last_close / r.prev_close - 1 : null,
    latestVolume: num(r.latest_volume),
    avgVolume3m: num(r.avg_volume),
    high52w: r.high_52w,
    low52w: r.low_52w,
  };
}

/** Market cap, P/E and their status, as written nightly by jobs.stats. */
export async function getFundamentals(id: number): Promise<Fundamentals | null> {
  const rows = await sql<{
    as_of: string | null; status: FundamentalsStatus; market_cap: number | null;
    pe_ttm: number | null; eps_ttm: number | null; eps_basis: "diluted" | "basic" | null;
    shares: string | null; shares_as_of: string | null; report_form: string | null;
    report_filed: string | null; source: string | null;
  }[]>`
    SELECT as_of_session::text AS as_of, fundamentals_status AS status, market_cap, pe_ttm,
           eps_ttm, eps_basis, shares_outstanding AS shares, shares_as_of::text,
           latest_report_form AS report_form, latest_report_filed::text AS report_filed,
           to_jsonb(k)->>'fundamentals_source' AS source  -- null before migration 0009
    FROM key_stats k WHERE security_id = ${id}`;
  if (!rows.length) return null;
  const r = rows[0];
  return {
    asOf: r.as_of, status: r.status, marketCap: r.market_cap, peTtm: r.pe_ttm,
    epsTtm: r.eps_ttm, epsBasis: r.eps_basis, shares: r.shares == null ? null : Number(r.shares),
    sharesAsOf: r.shares_as_of, reportForm: r.report_form, reportFiled: r.report_filed,
    source: r.source === "yahoo" ? "yahoo" : "sec",
  };
}

export interface Classification {
  sicCode: number | null;
  sicDescription: string | null;
  yahooSector: string | null;
  yahooIndustry: string | null;
}

/** The SEC industry code behind our sector, and Yahoo's own sector and industry (SPEC §5.3). */
export async function getClassification(id: number, cik: number | null): Promise<Classification> {
  const sic = cik == null ? [] : await sql<{ code: number | null; description: string | null }[]>`
    SELECT sic_code AS code, sic_description AS description FROM sec_companies WHERE cik = ${cik}`;
  let yahoo: { sector: string | null; industry: string | null }[] = [];
  try {
    // to_jsonb: the columns arrive with migration 0010, the table with 0009.
    yahoo = await sql<{ sector: string | null; industry: string | null }[]>`
      SELECT to_jsonb(p)->>'sector' AS sector, to_jsonb(p)->>'industry' AS industry
      FROM provider_fundamentals p WHERE security_id = ${id}`;
  } catch (e) {
    if ((e as { code?: string }).code !== "42P01") throw e; // undefined_table
  }
  return {
    sicCode: sic[0]?.code ?? null, sicDescription: sic[0]?.description ?? null,
    yahooSector: yahoo[0]?.sector ?? null, yahooIndustry: yahoo[0]?.industry ?? null,
  };
}

/** Filings shown on the chart and in the list: every kept form except amendments (§2.2). */
export async function getFilingEvents(cik: number | null): Promise<ChartEvent[]> {
  if (cik == null) return [];
  const rows = await sql<{
    accession_no: string; form_type: string; accepted_at: Date; session: string;
    title: string; url: string; is_earnings: boolean;
  }[]>`
    SELECT accession_no, form_type, accepted_at, session_date::text AS session, title, url,
           is_earnings
    FROM filings WHERE cik = ${cik} AND NOT is_amendment
    ORDER BY accepted_at DESC`;
  return rows.map((r) => ({
    id: r.accession_no, kind: "filing", session: r.session, at: r.accepted_at.toISOString(),
    label: r.form_type, title: r.title, source: "SEC EDGAR", url: r.url,
    earnings: r.is_earnings,
  }));
}

export interface StockSummary {
  tagline: string | null; // one short line; null when written before migration 0031
  business: string;
  recent: string;
  writtenOn: string;
  asOf: string;
}

/**
 * The AI-written company summary (SPEC §6.5): the newest one, if written within 30 days of the
 * stock's latest price. Null before the summary migration has run, so a deploy that lands before
 * the nightly job never breaks the page.
 */
export async function getSummary(id: number): Promise<StockSummary | null> {
  try {
    // Through to_jsonb, so the site can be deployed before migration 0031 adds the tagline.
    const rows = await sql<{ tagline: string | null; business: string; recent: string; written_on: string; as_of: string }[]>`
      SELECT to_jsonb(stock_summaries)->>'tagline' AS tagline, business, recent, written_on::text,
             as_of_session::text AS as_of
      FROM stock_summaries
      WHERE security_id = ${id}
        AND written_on >= (SELECT max(session_date) FROM daily_prices WHERE security_id = ${id}) - 30
      ORDER BY written_on DESC LIMIT 1`;
    if (!rows.length) return null;
    const r = rows[0];
    return { tagline: r.tagline, business: r.business, recent: r.recent, writtenOn: r.written_on, asOf: r.as_of };
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return null; // undefined_table
    throw e;
  }
}

/** The stored analytics (SPEC §6.3), or null before the analytics job has run for the stock. */
export async function getAnalytics(id: number): Promise<Analytics | null> {
  const rows = await sql<{ as_of: string; metrics: AnalyticsMetrics; series: AnalyticsSeries }[]>`
    SELECT as_of_session::text AS as_of, metrics, series
    FROM analytics_latest WHERE security_id = ${id}`;
  if (!rows.length) return null;
  return { asOf: rows[0].as_of, metrics: rows[0].metrics, series: rows[0].series };
}

/** The weekly risk and outlook scores (SPEC §6.7), or null before the job has run. */
export async function getScores(id: number): Promise<Scores | null> {
  try {
    const rows = await sql<{ as_of: string; scores: ScoresDoc }[]>`
      SELECT as_of_session::text AS as_of, scores FROM stock_scores WHERE security_id = ${id}`;
    return rows.length ? { asOf: rows[0].as_of, scores: rows[0].scores } : null;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return null; // undefined_table
    throw e;
  }
}

/** Names and sectors of the stocks in the correlation lists, by security id. */
export async function getPeerNames(
  ids: number[],
): Promise<Map<number, { name: string; sector: string | null }>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ security_id: number; name: string; sector: string | null }[]>`
    SELECT security_id, name, sector FROM securities WHERE security_id = ANY(${ids})`;
  return new Map(rows.map((r) => [r.security_id, { name: r.name, sector: r.sector }]));
}

/** News headlines (red dots, SPEC §2.4): only headline, source, time and link are stored. */
export async function getNewsEvents(id: number): Promise<ChartEvent[]> {
  const rows = await sql<{
    article_id: string; published_at: Date; session: string; headline: string; source: string;
    url: string;
  }[]>`
    SELECT article_id::text, published_at, session_date::text AS session, headline, source, url
    FROM news_articles WHERE security_id = ${id}
    ORDER BY published_at DESC`;
  return rows.map((r) => ({
    id: `news-${r.article_id}`, kind: "news", session: r.session,
    at: r.published_at.toISOString(), label: "News", title: r.headline, source: r.source,
    url: r.url, earnings: false,
  }));
}

/**
 * The statement items behind the financial ratios (SPEC §6.4), Latest (TTM) first then the
 * fiscal years newest first, and the sec.gov link of every filing their values come from.
 */
export async function getStatements(cik: number | null): Promise<{
  rows: StatementRow[]; urls: Record<string, string>;
}> {
  if (cik == null) return { rows: [], urls: {} };
  const rows = await sql<{
    period_kind: "FY" | "TTM"; period_end: string; fiscal_year: number; accession_no: string | null;
    items: Record<string, number>; sources: Record<string, ItemSource>;
  }[]>`
    SELECT period_kind, period_end::text, fiscal_year, accession_no, items, sources
    FROM financial_statements WHERE cik = ${cik}
    ORDER BY period_kind = 'FY', period_end DESC`;
  const links = await sql<{ accession_no: string; url: string }[]>`
    SELECT accession_no, url FROM filings
    WHERE cik = ${cik} AND form_type IN ('10-K', '10-Q', '10-K/A', '10-Q/A')`;
  return {
    rows: rows.map((r) => ({
      kind: r.period_kind, end: r.period_end, fiscalYear: r.fiscal_year,
      accessionNo: r.accession_no, items: r.items, sources: r.sources,
    })),
    urls: Object.fromEntries(links.map((l) => [l.accession_no, l.url])),
  };
}

/**
 * Open-market purchases and sales reported on Form 4 over the last 12 months (SPEC §6.8),
 * newest first. Empty when jobs.insiders has not run yet (42P01: the table is missing).
 */
export async function getInsiderTrades(cik: number | null): Promise<InsiderTrade[]> {
  if (cik == null) return [];
  try {
    const rows = await sql<{
      accession_no: string; seq: number; owner_name: string; owner_role: string;
      trade_date: string; code: "P" | "S"; shares: number; price: number | null;
      shares_after: number | null; planned: boolean; after_exercise: boolean;
    }[]>`
      SELECT accession_no, seq, owner_name, owner_role, trade_date::text AS trade_date, code,
             shares, price, shares_after, planned, after_exercise
      FROM insider_trades
      WHERE cik = ${cik} AND trade_date >= current_date - 365
      ORDER BY trade_date DESC, accession_no DESC, seq
      LIMIT 200`;
    return rows.map((r) => ({
      accessionNo: r.accession_no, seq: r.seq, ownerName: r.owner_name, ownerRole: r.owner_role,
      tradeDate: r.trade_date, code: r.code, shares: r.shares, price: r.price,
      sharesAfter: r.shares_after, planned: r.planned, afterExercise: r.after_exercise,
    }));
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return [];
    throw e;
  }
}
