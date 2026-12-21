// Insider trades (SPEC §6.8): the open-market purchases and sales that officers, directors and
// 10% owners reported on Form 4, and the words that sum them up. Public SEC data; not advice.

import { formatCompact } from "@/lib/format";

export type InsiderTrade = {
  accessionNo: string; seq: number; ownerName: string; ownerRole: string; tradeDate: string;
  code: "P" | "S"; shares: number; price: number | null; sharesAfter: number | null;
  planned: boolean; afterExercise: boolean;
};

export type InsiderSummary = {
  buyers: number; bought: number; boughtTrades: number;
  sellers: number; sold: number; soldTrades: number;
  soldPlanned: number; soldAfterExercise: number;
};

export function tradeValue(t: InsiderTrade): number | null {
  return t.price == null ? null : t.shares * t.price;
}

export function summarize(trades: InsiderTrade[]): InsiderSummary {
  const buyers = new Set<string>(), sellers = new Set<string>();
  const s: InsiderSummary = {
    buyers: 0, bought: 0, boughtTrades: 0, sellers: 0, sold: 0, soldTrades: 0,
    soldPlanned: 0, soldAfterExercise: 0,
  };
  for (const t of trades) {
    const v = tradeValue(t) ?? 0;
    if (t.code === "P") {
      buyers.add(t.ownerName); s.bought += v; s.boughtTrades += 1;
    } else {
      sellers.add(t.ownerName); s.sold += v; s.soldTrades += 1;
      if (t.planned) s.soldPlanned += v;
      if (t.afterExercise) s.soldAfterExercise += v;
    }
  }
  s.buyers = buyers.size;
  s.sellers = sellers.size;
  return s;
}

const money = (v: number) => `$${formatCompact(v)}`;
const people = (n: number) => `${n} ${n === 1 ? "insider" : "insiders"}`;

/** One or two sentences on the last 12 months, purchases first. */
export function insiderSentence(s: InsiderSummary): string {
  if (s.boughtTrades === 0 && s.soldTrades === 0) {
    return "No open-market purchases or sales by insiders were reported in the last 12 months.";
  }
  const parts: string[] = [];
  parts.push(s.boughtTrades
    ? `${people(s.buyers)} bought ${money(s.bought)} of shares`
    : "no insider bought shares on the open market");
  if (s.soldTrades) {
    let sold = `${people(s.sellers)} sold ${money(s.sold)}`;
    const notes: string[] = [];
    if (s.soldPlanned > 0) notes.push(`${money(s.soldPlanned)} under pre-arranged plans`);
    if (s.soldAfterExercise > 0) notes.push(`${money(s.soldAfterExercise)} right after exercising options`);
    if (notes.length) sold += ` (${notes.join("; ")})`;
    parts.push(sold);
  } else {
    parts.push("none sold");
  }
  return `In the last 12 months, ${parts[0]}; ${parts[1]}.`;
}

/** "ARROYO MANUEL" -> "Arroyo Manuel": as filed (last name first), in title case. */
const UPPER = new Set(["LLC", "LP", "LLP", "II", "III", "IV", "L.P.", "N.A."]);

export function ownerName(name: string): string {
  // The job writes "NAME and 2 others" when one report has several owners: keep that tail as is.
  const m = /^(.*?)( and \d+ others?)$/.exec(name);
  if (m) return ownerName(m[1]) + m[2];
  return name.split(/\s+/).filter(Boolean).map((w) => {
    if (UPPER.has(w.toUpperCase())) return w.toUpperCase();
    return w.toLowerCase().replace(/(^|[-'(])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
  }).join(" ");
}

export function filingIndexUrl(cik: number, accessionNo: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accessionNo.replace(/-/g, "")}/${accessionNo}-index.htm`;
}
