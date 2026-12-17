// How market cap and P/E are shown, including "n/a", "n/m" and "stale" (SPEC §6.2).
// Pure, unit-tested. The numbers come from key_stats, written nightly by jobs.stats.
import { formatCompact, formatDate, formatShares } from "@/lib/format";

export type FundamentalsStatus =
  | "ok" | "foreign_filer" | "multi_class" | "missing" | "stale" | "negative_eps";

export interface Fundamentals {
  asOf: string | null;
  status: FundamentalsStatus;
  marketCap: number | null;
  peTtm: number | null;
  epsTtm: number | null;
  epsBasis: "diluted" | "basic" | null;
  shares: number | null;
  sharesAsOf: string | null;
  reportForm: string | null;
  reportFiled: string | null;
  /** Where market cap and P/E came from: SEC filings, or Yahoo Finance when SEC data
   *  can't give them (foreign issuers, several share classes, missing data). */
  source?: "sec" | "yahoo";
}

export interface StatCell {
  value: string;
  reason?: string;  // short, always visible (phones have no hover)
  note?: string;    // full explanation: tooltip and screen-reader text
  stale?: boolean;
}

const FOREIGN = "Not available for foreign issuers. They file 20-F or 40-F annual reports, "
  + "so SEC data has no comparable share count or quarterly earnings.";
const MULTI = "Not available for companies with several share classes. SEC data gives one "
  + "share count per class, and the market cap would need every class priced.";

const YAHOO = "Yahoo Finance";
const YAHOO_WHY = "SEC data has no usable share count or 12-month EPS for this company.";

/** Market cap and P/E from Yahoo Finance's figures, brought to our last close. */
function yahooCells(f: Fundamentals): { marketCap: StatCell; pe: StatCell } {
  const asOf = f.sharesAsOf ? ` (Yahoo figures of ${formatDate(f.sharesAsOf)})` : "";
  const marketCap: StatCell = f.marketCap != null
    ? {
        value: `$${formatCompact(f.marketCap)}`, reason: YAHOO,
        note: `From Yahoo Finance: last close × ${formatShares(f.shares)} shares, every share `
          + `class counted in shares of this ticker${asOf}. ${YAHOO_WHY}`,
      }
    : { value: "n/a", reason: "No share count", note: "Neither SEC data nor Yahoo Finance "
        + "has a share count for this company." };
  const eps = f.epsTtm != null ? `$${f.epsTtm.toFixed(2)}` : null;
  let pe: StatCell;
  if (f.epsTtm == null) {
    pe = { value: "n/a", reason: "No 12-month EPS", note: "Neither SEC data nor Yahoo Finance "
      + "has earnings per share over the last 12 months for this company." };
  } else if (f.epsTtm <= 0 || f.peTtm == null) {
    pe = { value: "n/m", reason: "Losses", note: "Not meaningful: earnings per share over the "
      + `last 12 months are zero or negative (${eps}, from Yahoo Finance${asOf}).` };
  } else {
    pe = { value: f.peTtm.toFixed(1), reason: YAHOO, note: "From Yahoo Finance: last close ÷ "
      + `earnings per share over the last 12 months (${eps}${asOf}). ${YAHOO_WHY}` };
  }
  return { marketCap, pe };
}

export function fundamentalsCells(f: Fundamentals | null): { marketCap: StatCell; pe: StatCell } {
  if (f == null) {
    const pending = { value: "—", note: "Not computed yet: runs nightly from SEC filings." };
    return { marketCap: pending, pe: pending };
  }
  if (f.source === "yahoo") return yahooCells(f);
  if (f.status === "foreign_filer") {
    const cell = { value: "n/a", reason: "Foreign issuer", note: FOREIGN };
    return { marketCap: cell, pe: cell };
  }
  if (f.status === "multi_class") {
    const cell = { value: "n/a", reason: "Several share classes", note: MULTI };
    return { marketCap: cell, pe: cell };
  }

  const stale = f.status === "stale";
  const staleNote = stale && f.reportFiled
    ? ` The latest ${f.reportForm ?? "10-K/10-Q"} was filed on ${formatDate(f.reportFiled)}, `
      + "more than 200 days ago, so this may be out of date."
    : stale ? " No recent 10-K or 10-Q, so this may be out of date." : "";

  const marketCap: StatCell = f.marketCap != null
    ? {
        value: `$${formatCompact(f.marketCap)}`,
        note: `Last close × ${formatShares(f.shares)} shares outstanding`
          + (f.sharesAsOf ? ` (reported as of ${formatDate(f.sharesAsOf)}).` : ".") + staleNote,
        stale,
      }
    : {
        value: "n/a", reason: "No share count",
        note: "SEC data has no recent count of shares outstanding for this company.",
      };

  const basis = f.epsBasis === "basic" ? "basic (diluted not reported)" : "diluted";
  const eps = f.epsTtm != null ? `$${f.epsTtm.toFixed(2)}` : null;
  let pe: StatCell;
  if (f.epsTtm == null) {
    pe = {
      value: "n/a", reason: "No 12-month EPS",
      note: "Needs four consecutive quarters of reported earnings per share in SEC data.",
    };
  } else if (f.epsTtm <= 0 || f.peTtm == null) {
    pe = {
      value: "n/m", reason: "Losses",
      note: "Not meaningful: earnings per share over the last 12 months are zero or negative "
        + `(${eps}, ${basis}).` + staleNote,
      stale,
    };
  } else {
    pe = {
      value: f.peTtm.toFixed(1),
      reason: f.epsBasis === "basic" ? "Basic EPS" : undefined,
      note: `Last close ÷ earnings per share over the last 12 months (${eps}, ${basis}).`
        + staleNote,
      stale,
    };
  }
  return { marketCap, pe };
}
