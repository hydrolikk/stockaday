// The screener's rules (SPEC §5.15): its filters, sort orders and ready-made screens, and how
// they travel in the page's address. Pure, unit-tested; screenerData.ts turns them into SQL.
import { formatCompact } from "./format";
import { factorWords } from "./scores";

/** What a filter reads: a column of screenerData.ts's query. */
export type Column = "sector" | "cap" | "pe" | "pe_percentile" | "swings" | "momentum" | "strength" | "bankruptcy_zone" | "buyers";
/** A value to match, or a range: `from` and `upTo` are included, `below` is not. */
export type Rule = { is: string } | { from?: number; below?: number; upTo?: number };
export interface Option { value: string; label: string; rule: Rule }
export interface Filter { key: string; label: string; any: string; column: Column; options: readonly Option[] }

// A P/E is "low for this company" in the lowest quarter of its own last 5 years.
const LOW_PE = 25;
const HIGH_PE = 75;

/** Every filter but the sector, whose choices come from the database. */
export const FILTERS = [
  {
    key: "size", label: "Company size", any: "Any size", column: "cap",
    options: [
      { value: "large", label: "Large: $10B or more", rule: { from: 10e9 } },
      { value: "mid", label: "Medium: $2B to $10B", rule: { from: 2e9, below: 10e9 } },
      { value: "small", label: "Small: $300M to $2B", rule: { from: 300e6, below: 2e9 } },
      { value: "micro", label: "Very small: under $300M", rule: { below: 300e6 } },
    ],
  },
  {
    key: "pe", label: "P/E", any: "Any P/E", column: "pe",
    options: [
      { value: "low", label: "Under 15", rule: { from: 0, below: 15 } },
      { value: "mid", label: "15 to 25", rule: { from: 15, below: 25 } },
      { value: "high", label: "25 or more", rule: { from: 25 } },
    ],
  },
  {
    key: "past", label: "P/E against its own past", any: "Any", column: "pe_percentile",
    options: [
      { value: "low", label: "Lower than usual", rule: { from: 0, below: LOW_PE } },
      { value: "usual", label: "About usual", rule: { from: LOW_PE, below: HIGH_PE } },
      { value: "high", label: "Higher than usual", rule: { from: HIGH_PE } },
    ],
  },
  {
    key: "swings", label: "Price swings", any: "Any", column: "swings",
    options: [
      { value: "calm", label: "Calm: under 30% a year", rule: { from: 0, below: 0.3 } },
      { value: "medium", label: "Medium: 30% to 60%", rule: { from: 0.3, below: 0.6 } },
      { value: "wide", label: "Wide: 60% or more", rule: { from: 0.6 } },
    ],
  },
  {
    key: "trend", label: "12-month price trend", any: "Any trend", column: "momentum",
    options: [ // the limits of factorWords, so the filter and the stock page agree
      { value: "top20", label: "Top 20% of stocks", rule: { from: 80 } },
      { value: "top40", label: "Top 40%", rule: { from: 60 } },
      { value: "bottom40", label: "Bottom 40%", rule: { upTo: 40 } },
      { value: "bottom20", label: "Bottom 20%", rule: { upTo: 20 } },
    ],
  },
  {
    key: "strength", label: "Financial strength", any: "Any", column: "strength",
    options: [
      { value: "strong", label: "Strong: 7 to 9 of 9", rule: { is: "strong" } },
      { value: "middle", label: "Middle: 4 to 6", rule: { is: "middle" } },
      { value: "weak", label: "Weak: 0 to 3", rule: { is: "weak" } },
    ],
  },
  {
    key: "bankruptcy", label: "Bankruptcy risk", any: "Any", column: "bankruptcy_zone",
    options: [
      { value: "safe", label: "Safe zone", rule: { is: "safe" } },
      { value: "grey", label: "Grey zone", rule: { is: "grey" } },
      { value: "distress", label: "Distress zone", rule: { is: "distress" } },
    ],
  },
  {
    key: "insiders", label: "Insider buying, 90 days", any: "Any", column: "buyers",
    options: [
      { value: "1", label: "1 insider or more", rule: { from: 1 } },
      { value: "2", label: "2 insiders or more", rule: { from: 2 } },
      { value: "3", label: "3 insiders or more", rule: { from: 3 } },
    ],
  },
] as const satisfies readonly Filter[];

export type FilterKey = (typeof FILTERS)[number]["key"];

export const SORTS = [
  { value: "size", label: "Largest company" },
  { value: "pe", label: "Lowest P/E" },
  { value: "past", label: "Lowest P/E against its past" },
  { value: "swings", label: "Calmest price" },
  { value: "trend", label: "Strongest 12-month trend" },
  { value: "strength", label: "Strongest finances" },
  { value: "insiders", label: "Most insiders buying" },
  { value: "name", label: "Ticker, A to Z" },
] as const;
export type SortKey = (typeof SORTS)[number]["value"];

export interface Screen {
  sector: string | null;
  choices: Partial<Record<FilterKey, string>>;
  /** Also stocks under $2 and barely traded ones, which the stock of the day leaves out too. */
  thin: boolean;
  sort: SortKey;
  page: number;
}

export const PAGE_SIZE = 50;
export const EMPTY: Screen = { sector: null, choices: {}, thin: false, sort: "size", page: 1 };

/** The floor of the stock of the day (SPEC §4.2): last close, and dollars traded on a usual day. */
export const MIN_PRICE = 2;
export const MIN_DOLLARS = 250_000;

type Params = Record<string, string | string[] | undefined>;

/** Reads the page's address. Anything it doesn't know is ignored, never an error. */
export function parseScreen(params: Params, sectors: readonly string[]): Screen {
  const one = (key: string) => {
    const v = params[key];
    return Array.isArray(v) ? v[0] : v;
  };
  const choices: Screen["choices"] = {};
  for (const f of FILTERS) {
    const v = one(f.key);
    if (f.options.some((o) => o.value === v)) choices[f.key] = v;
  }
  const sector = one("sector");
  const page = one("page") ?? "";
  return {
    sector: sector !== undefined && sectors.includes(sector) ? sector : null,
    choices,
    thin: one("thin") === "1",
    sort: SORTS.find((s) => s.value === one("sort"))?.value ?? EMPTY.sort,
    page: /^[1-9]\d{0,3}$/.test(page) ? Number(page) : 1,
  };
}

/** The address of a screen: only what differs from the empty one, always in the same order. */
export function screenHref(s: Partial<Screen>): string {
  const q = new URLSearchParams();
  if (s.sector) q.set("sector", s.sector);
  for (const f of FILTERS) {
    const v = s.choices?.[f.key];
    if (v) q.set(f.key, v);
  }
  if (s.thin) q.set("thin", "1");
  if (s.sort && s.sort !== EMPTY.sort) q.set("sort", s.sort);
  if (s.page && s.page > 1) q.set("page", String(s.page));
  const query = q.toString();
  return query ? `/screener?${query}` : "/screener";
}

/** The filters in use, as column and rule. */
export function rulesOf(s: Pick<Screen, "sector" | "choices">): { column: Column; rule: Rule }[] {
  const rules: { column: Column; rule: Rule }[] = [];
  if (s.sector) rules.push({ column: "sector", rule: { is: s.sector } });
  for (const f of FILTERS) {
    const option = f.options.find((o) => o.value === s.choices[f.key]);
    if (option) rules.push({ column: f.column, rule: option.rule });
  }
  return rules;
}

/** Screens to start from. They describe the figures; none says to buy. */
export const PRESETS = [
  {
    id: "steady", label: "Strong, calm and cheaper than usual",
    text: "Strong finances, a calm price and a P/E in the lowest quarter of its own last 5 years",
    choices: { past: "low", swings: "calm", strength: "strong" },
  },
  {
    id: "climbing", label: "Strong finances, strong trend",
    text: "Strong finances, and a 12-month price trend in the top 20% of stocks",
    choices: { trend: "top20", strength: "strong" },
  },
  {
    id: "insiders", label: "Insiders buying, cheaper than usual",
    text: "At least 2 insiders bought in the last 90 days, with a P/E lower than usual",
    choices: { past: "low", insiders: "2" },
  },
  {
    id: "giants", label: "Large and calm",
    text: "Companies worth $10B or more whose price moves little",
    choices: { size: "large", swings: "calm" },
  },
] as const satisfies readonly { id: string; label: string; text: string; choices: Screen["choices"] }[];

/** How many filters are in use, for the button that folds them away on phones. */
export function filterCount(s: Screen): number {
  return rulesOf(s).length + (s.thin ? 1 : 0);
}

/** The ready-made screen that this one is, if any: same filters, whatever the order. */
export function presetOf(s: Screen): string | null {
  if (s.sector || s.thin) return null;
  const same = (a: Screen["choices"], b: Screen["choices"]) => FILTERS.every((f) => a[f.key] === b[f.key]);
  return PRESETS.find((p) => same(p.choices, s.choices))?.id ?? null;
}

/** "213 stocks match", "1 stock matches", "No stock matches". */
export function matchText(n: number): string {
  if (n === 0) return "No stock matches";
  return n === 1 ? "1 stock matches" : `${n.toLocaleString("en-US")} stocks match`;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

/** One stock's row, as the page shows it. A dash stands for a figure the stock doesn't have. */
export interface ScreenRow {
  id: number;
  ticker: string;
  name: string;
  sector: string | null;
  close: number | null;
  change1d: number | null;
  cap: number | null;
  pe: number | null;
  pePercentile: number | null;
  swings: number | null;
  momentum: number | null;
  strength: "strong" | "middle" | "weak" | null;
  strengthScore: number | null;
  zone: "safe" | "grey" | "distress" | null;
  buyers: number;
  bought: number;
}

const NONE = "—";

export function capText(v: number | null): string {
  return v == null ? NONE : `$${formatCompact(v)}`;
}

export function peText(v: number | null): string {
  return v == null || v <= 0 ? NONE : v.toFixed(1);
}

/** The P/E's place in its own past, in the filter's words. */
export function pastText(p: number | null): string | null {
  if (p == null) return null;
  return p < LOW_PE ? "Lower than usual" : p < HIGH_PE ? "About usual" : "Higher than usual";
}

export function swingsText(v: number | null): string {
  return v == null ? NONE : `${Math.round(v * 100)}%`;
}

export function trendText(p: number | null): string {
  return p == null ? NONE : factorWords(p);
}

export function buyersText(n: number): string {
  return n === 0 ? NONE : `${n} bought`;
}
