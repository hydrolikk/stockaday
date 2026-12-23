import { describe, expect, it } from "vitest";
import { aboutCompany, namesCompany, rankEvents } from "@/lib/relevance";

// Invented companies and headlines, in the shapes the news feed uses.
const DAY = "2026-11-05";
const BEFORE = "2026-11-04";
const news = (title: string, session = DAY, at = `${session}T14:00:00.000Z`) =>
  ({ kind: "news" as const, title, label: "News", earnings: false, session, at });
const filing = (title: string, session = DAY) =>
  ({ kind: "filing" as const, title, label: "8-K", earnings: title.includes("2.02"), session, at: `${session}T12:00:00.000Z` });
const ACME = { securityName: "Acme Animal Health Inc. Class A Common Stock", ticker: "ACMX" };
const order = (events: ReturnType<typeof news | typeof filing>[], company = ACME) =>
  rankEvents(events, DAY, company).map((e) => e.title);

describe("the most telling event of a spike", () => {
  it("goes from the reason for the move to round-ups", () => {
    const best = [
      "Acme Animal shares are trading lower after the company cut its outlook.",
      "Acme Animal Q3 Adj. EPS $1.75 Beats $1.51 Estimate, Sales $2.391B Beat $2.304B Estimate",
      "Acme Animal Health Reports Third Quarter Results",
      "Acme Animal Raises FY2026 Adj EPS Guidance from $6.15-$6.25 to $6.25-$6.35 vs $6.28 Est",
      "8-K — Earnings release (Item 2.02)",
      "Acme Animal Faces New Antitrust Fine",
      "8-K — Material agreement (Item 1.01) + 1 more item",
      "Example Bank Downgrades Acme Animal to Neutral, Lowers Price Target to $65",
      "10-Q — Quarterly report for the period ended 30 Sep 2026",
      "8-K — Shareholder vote results (Item 5.07)",
      "Should You Buy Acme Animal Before Earnings?",
      "Rivalco, Acme Animal And Other Big Stocks Moving Lower On Thursday",
      "Rivalco Unveils $600 Million Buyback",
      "Top 10 High Growth Dividend Stocks For November 2026",
    ];
    const events = best.map((t) => (/^(8-K|10-Q)/.test(t) ? filing(t) : news(t)));
    expect(order([...events].reverse())).toEqual(best);
  });

  it("prefers the spike's own session, then the newest, among equals", () => {
    expect(order([
      news("Acme Animal Opens a Plant", BEFORE),
      news("Acme Animal Signs a Supply Deal", DAY, `${DAY}T09:00:00.000Z`),
      news("Acme Animal Names a Finance Chief", DAY, `${DAY}T15:00:00.000Z`),
    ])).toEqual(["Acme Animal Names a Finance Chief", "Acme Animal Signs a Supply Deal", "Acme Animal Opens a Plant"]);
  });

  it("reads a fall with its size as a reason, even in a question; not a plain question", () => {
    expect(order([
      news("Why Is Acme Animal Stock Falling Today?"),
      news("Acme Animal Is Down 24.1% After Cutting Guidance. Has The Case Changed?"),
      filing("8-K — Other events (Item 8.01)"),
    ])[0]).toBe("Acme Animal Is Down 24.1% After Cutting Guidance. Has The Case Changed?");
  });

  it("does not take a share offering for a round-up", () => {
    expect(order([
      filing("8-K — Other events (Item 8.01)"), news("Acme Animal Prices Offering Of 7M Shares Of Common Stock"),
    ])[0]).toBe("Acme Animal Prices Offering Of 7M Shares Of Common Stock");
  });
});

describe("naming the company", () => {
  const names = (security: string, ticker: string, title: string) => namesCompany(security, ticker)(title);

  it("by the name headlines use", () => {
    expect(names("Coca-Cola Company (The) Common Stock", "KO", "Coca-Cola raises its outlook")).toBe(true);
    expect(names("Fiverr International Ltd. Ordinary Shares, no par value", "FVRR", "Fiverr Intl lowers guidance")).toBe(true);
    expect(names("Gildan Activewear, Inc. Class A Sub. Vot. Common Stock", "GIL", "Gildan stock slides")).toBe(true);
    expect(names("Embraer S.A. Common Stock", "EMBJ", "Embraer’s order book grows")).toBe(true);
    expect(names("U.S. Bancorp Common Stock", "USB", "US Bancorp names a new chief")).toBe(true);
  });

  it("by its symbol, but not a two-letter word", () => {
    expect(names("Zoetis Inc. Class A Common Stock", "ZTS", "ZTS Q1 deep dive")).toBe(true);
    expect(names("C3.ai, Inc. Class A Common Stock", "AI", "The AI trade cools")).toBe(false);
    expect(names("C3.ai, Inc. Class A Common Stock", "AI", "Three things to know (NYSE:AI)")).toBe(true);
    for (const how of ["(NASDAQ:AI)", "NasdaqGS: AI", "Nasdaq: AI"]) {
      expect(names("C3.ai, Inc. - Class A Common Stock", "AI", `Three things to know ${how}`)).toBe(true);
    }
  });

  it("not by a word many names share, nor by an ordinary word", () => {
    expect(names("American International Group, Inc. New Common Stock", "AIG", "American stocks slip")).toBe(false);
    expect(names("American International Group, Inc. New Common Stock", "AIG", "American International cuts jobs")).toBe(true);
    expect(names("Bank of America Corporation Common Stock", "BAC", "Bank of Japan holds rates")).toBe(false);
    expect(names("Visa Inc.", "V", "New visa rules worry airlines")).toBe(false);
    expect(names("Visa Inc.", "V", "Visa Wins A Court Case")).toBe(true);
  });
});

describe("headlines about the company, apart from related coverage", () => {
  const about = aboutCompany(ACME.securityName, ACME.ticker);

  it("keeps the company's own news, comment on it included", () => {
    for (const t of [
      "Acme Animal Faces New Antitrust Fine", "Should You Buy Acme Animal Before Earnings?",
      "Example Bank Downgrades Acme Animal to Neutral", "What Is Acme Animal (ACMX) Signaling With Its New Launch?",
    ]) expect(about(t), t).toBe(true);
  });

  it("sets aside rivals, market reports and round-ups, even those that list it", () => {
    for (const t of [
      "Rivalco Unveils $600 Million Buyback",
      "Veterinary Drugs Market Forecast to Grow from $32.5 Billion (2025) to $48.31 Billion by 2031, Profiling Rivalco, Acme Animal & 13 Other Key Players",
      "Global Animal Antibiotics Market Report 2026 | Capitalize on $5.73 Billion with Acme Animal and Rivalco",
      "The Example Analyst Blog Highlights Rivalco, Acme Animal and Thirdco",
      "Rivalco, Acme Animal And Other Big Stocks Moving Lower On Thursday",
      "Top 50 High-Quality Dividend Growth Stocks For December 2026",
    ]) expect(about(t), t).toBe(false);
  });
});
