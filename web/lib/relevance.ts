// Which event says most about a volume spike (SPEC §6.3, metric 5), and which headlines are about the
// company itself (the news list, SPEC §5.3). Fixed rules on the titles we
// store, no model: a headline that says why the shares moved, then the results, then the
// company's own news, then filings, then commentary, round-ups and other companies' news.
// Pure functions, unit-tested.
import type { ChartEvent } from "@/lib/events";
import { companyName } from "@/lib/names";

export type RankedEvent = Pick<ChartEvent, "kind" | "title" | "label" | "earnings" | "session" | "at">;

const set = (words: string) => new Set(words.split(" "));
/** The legal form ends a company's name; headlines also drop the words after it here. */
const LEGAL = set("inc incorporated corp corporation co company companies ltd limited plc llc lp nv sa ag se");
const DROPPED = set("group holding holdings enterprises international technologies trust reit parent");
/** First words shared by many companies: they never stand for one alone. */
const COMMON = set("american first general global national united universal international new southern western pacific");
const SMALL = set("of the and de for");

/** Lower-case words between single spaces, "U.S." as "us" and without possessives. */
const plain = (s: string) =>
  ` ${s.replace(/\b([A-Za-z])\.(?=[A-Za-z]\b|\W|$)/g, "$1").toLowerCase().replace(/[’']s\b/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Tells whether a headline names the company: by its ticker ("(KO)", "NYSE:KO", "NasdaqGS: AAPL",
 * or the bare symbol from three letters up), by the first two words of its name (one, if it has
 * only one), or by the first word before "stock" or "shares" ("Gildan Stock Slides", for Gildan
 * Activewear).
 */
export function namesCompany(securityName: string, ticker: string): (title: string) => boolean {
  let words = plain(companyName(securityName)).trim().split(" ");
  if (words[0] === "the") words.shift();
  const end = words.findIndex((w, i) => i > 0 && LEGAL.has(w));
  if (end > 0) words = words.slice(0, end);
  while (words.length > (COMMON.has(words[0]) ? 2 : 1) && DROPPED.has(words[words.length - 1])) words.pop();
  let n = 0;
  for (let big = 0; n < words.length && big < 2; n++) if (!SMALL.has(words[n])) big++;
  const name = ` ${words.slice(0, n).join(" ")} `;
  const short = COMMON.has(words[0]) ? null : new RegExp(`^ ${words[0]} (?:stock|shares) `);
  const t = escape(ticker);
  const symbol = new RegExp(`\\(${t}\\)|(?:NYSE|N(?:ASDAQ|asdaq)(?:[A-Z]{2})?|\\$)\\s*:?\\s*${t}\\b${/^[A-Z]{3,}$/.test(ticker) ? `|\\b${t}\\b` : ""}`);
  return (title) => {
    const text = plain(title);
    // A one-word name must be capitalised: "Visa", not "visa".
    const named = text.includes(name)
      && (n > 1 || (title.match(/[A-Za-z0-9]+/g) ?? []).some((w) => w.toLowerCase() === words[0] && !/^[a-z]/.test(w)));
    return named || short?.test(text) || symbol.test(title);
  };
}

const MOVED = "(?:up|down|higher|lower|surg(?:es|ed|ing)|soar(?:s|ed|ing)|jump(?:s|ed|ing)|climb(?:s|ed|ing)|gain(?:s|ed|ing)"
  + "|pop(?:s|ped)|ris(?:es|ing)|rose|rall(?:ies|ied|ying)|spik(?:es|ed|ing)|plung(?:es|ed|ing)|fall(?:s|ing)|fell"
  + "|drop(?:s|ped|ping)|slid(?:es|ing)?|sink(?:s|ing)|sank|tumbl(?:es|ed|ing)|slump(?:s|ed|ing)|crash(?:es|ed|ing)"
  + "|declin(?:es|ed|ing)|slip(?:s|ped|ping)|dip(?:s|ped))";
/** "Shares are trading lower after …", "Stock plunges on …", "Is down 24% after …". */
const REASON = new RegExp(`\\b(?:shares?|stock)\\b.{0,20}\\b${MOVED}\\b.*\\b(?:after|on|as|amid|following)\\b|\\bstock reacts to\\b`, "i");
const REASON_PCT = /\b(?:up|down) [\d.]+% (?:after|on|as|amid|following)\b/i;
const BEAT = /\b(?:beats?|miss(?:es)?|tops?|lags?|surpass(?:es)?|exceeds?)\b.*\b(?:estimates?|expectations|consensus|forecasts?)\b|\b(?:EPS|earnings|revenue)\b.*\b(?:beat|miss)\b/i;
const RESULTS = /\b(?:reports?|announces?|posts?)\b.*\b(?:results|earnings|quarter|profit|loss)\b/i;
const GUIDANCE = /\bguidance\b|\bsees (?:Q\d|FY)/i;
const ANALYST = /\b(?:upgrades|downgrades|initiates|reinstates)\b/i;
const COMMENTARY = /\?|\bshould you\b|\bhere['’]s\b|^(?:why|what|how|is|are|can)\b|\bbuy,? (?:sell,? )?or (?:sell|hold)\b|\b(?:transcript|snapshot|call (?:summary|highlights)|key metrics|analyst questions|fair value|undervalued|overvalued|valuation|price target|rating|earnings (?:preview|expectations|forecast|call|summary|review)|what to expect|recap|investor presentation)\b/i;
const ROUNDUP = /\bother\b.{0,20}\bstocks\b|\b\d+ (?:[\w&-]+ ){0,4}stocks\b|\bstocks (?:moving|making|to (?:watch|buy)|on the move)\b|\b(?:on deck|earnings scheduled|week ahead|rundown|stock market today|company news for|analyst blog highlights|industry outlook highlights|movers|whale activity|unusual volume|key players|market (?:forecast|size|report))\b|\bstocks\b.*\bsession\b/i;

/** 8-K items that can move a share by themselves, and those that rarely do. */
const DEAL = /Item (?:1\.01|1\.02|1\.03|1\.05|2\.01|2\.05|2\.06|3\.01|4\.02|5\.01|5\.02)\b/;
const ROUTINE = /Item (?:1\.04|5\.03|5\.04|5\.05|5\.07|5\.08)\b/;

/**
 * Tells whether a headline is about the company itself, rather than a rival it was tagged with, a
 * market report that only lists it, or a round-up of many stocks (the "Related coverage" list).
 */
export function aboutCompany(securityName: string, ticker: string): (title: string) => boolean {
  const named = namesCompany(securityName, ticker);
  return (title) => named(title) && !ROUNDUP.test(title);
}

/** How much a title says about why a stock traded so much; higher is better. */
function score(e: RankedEvent, named: (title: string) => boolean): number {
  if (e.kind === "filing") {
    if (e.earnings) return 60;
    return DEAL.test(e.title) ? 35 : ROUTINE.test(e.title) ? 15 : 25;
  }
  const { title } = e;
  if (ROUNDUP.test(title)) return named(title) ? 5 : 0;
  if (!named(title)) return 2;
  if (REASON_PCT.test(title)) return 80;
  if (ANALYST.test(title)) return 30;
  if (COMMENTARY.test(title)) return 10;
  if (REASON.test(title)) return 80;
  if (BEAT.test(title)) return 75;
  if (RESULTS.test(title)) return 70;
  return GUIDANCE.test(title) ? 65 : 40;
}

/**
 * A spike's events, the most telling first. Equal ones: those of the spike's own session before
 * the session before it, then the newest.
 */
export function rankEvents<E extends RankedEvent>(
  events: E[], session: string, company: { securityName: string; ticker: string },
): E[] {
  const named = namesCompany(company.securityName, company.ticker);
  return events
    .map((e) => ({ e, points: score(e, named), same: e.session === session ? 1 : 0 }))
    .sort((a, b) => b.points - a.points || b.same - a.same || b.e.at.localeCompare(a.e.at))
    .map((r) => r.e);
}
