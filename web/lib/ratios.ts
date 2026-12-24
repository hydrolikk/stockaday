// Financial ratios (SPEC §6.4): the card `jobs.analytics` stores in analytics_latest
// (metrics.ratios, series.ratios), the statements behind it (financial_statements), and the
// pure helpers the FinancialRatios component uses. Unit-tested.
//
// lib/ratio-definitions.json is a copy of shared/ratios.json (the site never reads outside
// web/); tests/ratios.test.ts checks the two are identical.
import { formatPercentile } from "@/lib/analytics";
import definitions from "@/lib/ratio-definitions.json";

type Num = number | null;
export type RatioFormat = "pct" | "times" | "days" | "usd";
export type Status = "ok" | "na" | "nm";
/** [value, status, reason] */
export type Cell = [Num, Status, string | null];

export interface RatioDef {
  id: string; label: string; format: RatioFormat; formula: string;
  /** Which way is better next to the sector; absent: no judgement (book value per share…). */
  better?: "higher" | "lower";
}
export interface RatioGroup { id: string; label: string; ratios: RatioDef[] }
export interface ItemDef { id: string; label: string }

export const RATIO_GROUPS = definitions.groups as RatioGroup[];
export const STATEMENT_ITEMS = definitions.items as ItemDef[];
export const RATIO_IDS = RATIO_GROUPS.flatMap((g) => g.ratios.map((r) => r.id));
const ITEM_LABELS = new Map(STATEMENT_ITEMS.map((i) => [i.id, i.label]));
const RATIO_DEFS = new Map(RATIO_GROUPS.flatMap((g) => g.ratios.map((r) => [r.id, r] as const)));

/**
 * The groups and ratios to show for one stock: a ratio with no value in any period ("n/a"
 * everywhere) is left out, and so is a group left empty. "n/m" counts as a value: it says
 * something (for example negative equity). Also returns the labels of the ratios left out.
 */
export function shownGroups(values: Record<string, Cell[]> | undefined): {
  groups: RatioGroup[]; hidden: string[];
} {
  const hidden: string[] = [];
  const groups = RATIO_GROUPS.map((g) => ({
    ...g,
    ratios: g.ratios.filter((r) => {
      const keep = (values?.[r.id] ?? []).some((c) => c[1] !== "na");
      if (!keep) hidden.push(r.label);
      return keep;
    }),
  })).filter((g) => g.ratios.length > 0);
  return { groups, hidden };
}

export function ratioDef(id: string): RatioDef {
  const d = RATIO_DEFS.get(id);
  if (!d) throw new Error(`unknown ratio ${id}`);
  return d;
}

export interface Period { kind: "FY" | "TTM"; end: string; fiscal_year: number }

export interface RatiosMetrics {
  status: "ok" | "none" | "foreign";
  stale?: boolean;
  latest_annual_filed?: string | null;
  periods?: Period[];                    // newest first: Latest (TTM), then FY0 back to FY−3
  values?: Record<string, Cell[]>;       // ratio id -> one cell per period
  notes?: string[];                      // "item: note"
  sector?: Record<string, [Num, number, Num]>;  // ratio id -> [median, companies, percentile]
}

export interface RatiosSeries {
  // [period end, fiscal year, net margin, asset turnover, leverage, ROE], oldest first
  dupont: [string, number, Cell, Cell, Cell, Cell][];
  // [period end, fiscal year, ROE, return without debt, tax rate, statutory rate used]
  leverage: [string, number, Cell, Cell, Num, boolean][];
}

export type Standing = "good" | "same" | "bad";

/**
 * How the stock's latest fiscal year compares with its sector, from its percentile among the
 * sector's companies (SPEC §6.4): the better third is "good", the worse third "bad", the middle
 * "same". Null when the ratio has no better side or there is no percentile.
 */
export function sectorStanding(
  def: RatioDef, sector: [Num, number, Num] | undefined, sectorName: string | null,
): { standing: Standing; text: string } | null {
  const pct = sector?.[2];
  if (!def.better || pct == null || !Number.isFinite(pct)) return null;
  const favourable = def.better === "higher" ? pct : 100 - pct;
  const standing: Standing = favourable >= 200 / 3 ? "good" : favourable <= 100 / 3 ? "bad" : "same";
  const peers = sectorName ? `${sectorName} companies` : "companies in its sector";
  const head = standing === "good" ? `Better than most ${peers}`
    : standing === "bad" ? `Worse than most ${peers}` : `About the same as most ${peers}`;
  return {
    standing,
    text: `${head}: ${formatPercentile(pct)} percentile in the latest fiscal year, `
      + `where ${def.better} is better.`,
  };
}

export interface ItemSource {
  tag?: string | string[];
  derived?: string;
  parts?: ItemSource[];
  accession_no?: string;
  filed?: string;
  note?: string;
  as_of?: string;
  ttm?: string[];
  derived_quarters?: number;
  multi_class?: boolean;
}

export interface StatementRow {
  kind: "FY" | "TTM";
  end: string;
  fiscalYear: number;
  accessionNo: string | null;
  items: Record<string, number>;
  sources: Record<string, ItemSource>;
}

const ok = (v: Num | undefined): v is number => v != null && Number.isFinite(v);
const signed = (v: number, s: string) => (Number(s.replace(/[^0-9.]/g, "")) === 0 || v >= 0 ? s : `−${s}`);

/** A ratio value in its format: 12.3%, 1.23×, 45 days, $12.34 (true minus signs). */
export function formatRatioValue(v: Num | undefined, format: RatioFormat): string {
  if (!ok(v)) return "—";
  switch (format) {
    case "pct": return `${signed(v, Math.abs(v * 100).toFixed(1))}%`;
    case "times": return `${signed(v, Math.abs(v).toFixed(2))}×`;
    case "days": {
      const s = signed(v, Math.abs(v).toFixed(0));
      return `${s} ${s === "1" ? "day" : "days"}`;
    }
    case "usd": return signed(v, `$${Math.abs(v).toFixed(2)}`);
  }
}

const UNIT: Record<RatioFormat, string | null> = { pct: "%", times: null, usd: "$", days: "days" };

/**
 * The unit a phone shows once beside the ratio's name, as its narrow cells leave it out (SPEC
 * §6.4). None for multiples, nor when the name says it ("Days sales outstanding").
 */
export function ratioUnit(def: RatioDef): string | null {
  return def.format === "days" && /^days /i.test(def.label) ? null : UNIT[def.format];
}

/** A ratio value for a phone's narrow cell: no unit, at most four digits (−1717, 13.7, 42K). */
export function shortRatioValue(v: Num | undefined, format: RatioFormat): string {
  if (!ok(v)) return "—";
  const abs = Math.abs(format === "pct" ? v * 100 : v);
  if (abs >= 999_950) return signed(v, `${(abs / 1e6).toFixed(1)}M`);
  if (abs >= 9_999.5) return signed(v, `${(abs / 1e3).toFixed(0)}K`);
  const digits = format === "days" || abs >= 99.95 ? 0 : format === "pct" || abs >= 9.995 ? 1 : 2;
  return signed(v, abs.toFixed(digits));
}

/** About how wide a value is in the small charts: 10px text, digits of equal width. */
const valueWidth = (text: string) =>
  [...text].reduce((w, c) => w + (/\d/.test(c) ? 6.2 : ({ ".": 3, "−": 5.5, "%": 9, "×": 5 }[c] ?? 8.5)), 0);

/**
 * The values of one small chart, all written the same way. In full, or, when one is wider than its
 * column, as a phone's narrow cells do: at most four digits, with the unit beside the title.
 */
export function fitValues(values: Num[], format: RatioFormat, column: number): { texts: string[]; unit: string | null } {
  const texts = values.map((v) => (ok(v) ? formatRatioValue(v, format) : "n/a"));
  if (texts.every((t) => valueWidth(t) + 2 <= column)) return { texts, unit: null };
  return { texts: values.map((v) => (ok(v) ? shortRatioValue(v, format) : "n/a")), unit: UNIT[format] };
}

/**
 * Shares a small chart's height between the two sides of its zero line, when each value is written
 * across the line from its bar. The bars keep one scale; a side with values on it is at least `line`
 * tall. "n/a" goes under the line, or above it when every value is a loss.
 */
export function splitAtZero(values: Num[], height: number, line: number): { above: number; scale: number; naBelow: boolean } {
  const nums = values.filter(ok);
  const losses = nums.some((v) => v < 0);
  const naBelow = !losses || nums.some((v) => v >= 0);
  const [up, down] = [Math.max(0, ...nums), Math.max(0, ...nums.map((v) => -v))];
  if (up + down === 0) return { above: height - line, scale: 0, naBelow };
  let scale = height / (up + down);
  if (losses && up * scale < line) scale = (height - line) / down;
  else if (naBelow && down * scale < line) scale = (height - line) / up;
  return { above: Math.max(up * scale, losses ? line : 0), scale, naBelow };
}

/** Statement money in compact form: $312.4B, −$1.1B, $504.0M. Shares as a count: 4.30B. */
export function formatItem(v: Num | undefined, item: string): string {
  if (!ok(v)) return "—";
  const abs = Math.abs(v);
  const [size, suffix]: [number, string] =
    abs >= 1e12 ? [1e12, "T"] : abs >= 1e9 ? [1e9, "B"] : abs >= 1e6 ? [1e6, "M"] : [1, ""];
  const digits = item === "shares" ? 2 : 1;
  const body = suffix ? `${(abs / size).toFixed(digits)}${suffix}` : Math.round(abs).toLocaleString("en-US");
  if (item === "shares") return body;
  return signed(v, `$${body}`);
}

const REASONS: Record<string, string> = {
  unclassified: "the balance sheet does not separate current from long-term items (as for banks and insurers).",
  latest_only: "it uses the last close, so it is shown for the latest column only.",
  multi_class: "the company has several share classes, and one share count would be misleading.",
  negative_equity: "shareholders' equity is zero or negative.",
  no_revenue: "revenue is zero or negative.",
  no_interest: "there is no interest expense.",
  no_inventory: "there is no inventory.",
  no_cost_of_revenue: "cost of revenue is zero or negative.",
  no_receivables: "there are no accounts receivable.",
  no_debt: "there is no interest-bearing debt.",
  no_purchases: "purchases (cost of revenue − opening + closing inventory) are zero or negative.",
  nonpositive_total_assets: "total assets are zero or negative.",
  nonpositive_current_liabilities: "there are no current liabilities.",
  nonpositive_total_liabilities: "there are no liabilities.",
  nonpositive_invested_capital: "equity plus interest-bearing debt is zero or negative.",
  not_finite: "the result is not a finite number.",
};

/** The text shown for a cell, and for one without a number ("n/a", "n/m") the reason why. */
export function cellText(cell: Cell, format: RatioFormat): { text: string; why: string | null } {
  const [v, status, reason] = cell;
  if (status === "ok") return { text: formatRatioValue(v, format), why: null };
  const text = status === "nm" ? "n/m" : "n/a";
  let why: string;
  if (reason?.startsWith("missing_")) {
    const item = reason.slice("missing_".length);
    const label = item === "shares" ? "the share count" : (ITEM_LABELS.get(item) ?? item.replaceAll("_", " ")).toLowerCase();
    why = `${label} is not reported for this period.`;
  } else {
    why = (reason && REASONS[reason]) ?? `${reason ?? "unknown"}.`;
  }
  const lead = status === "nm" ? "Not meaningful" : "Not available";
  return { text, why: `${lead}: ${why}` };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Column heading and sub-line: ["Latest (TTM)", "12 months to Sep 2026"], ["FY2025", "Year to Jun 2025"]. */
export function periodLabel(kind: "FY" | "TTM", end: string, fiscalYear: number): [string, string] {
  if (kind === "TTM") return ["Latest (TTM)", `12 months to ${monthYear(end)}`];
  return [`FY${fiscalYear}`, `Year to ${monthYear(end)}`];
}

/** The same heading for a phone: ["Latest", "Sep 2026"], ["FY25", "Jun 2025"]. */
export function shortPeriodLabel(kind: "FY" | "TTM", end: string, fiscalYear: number): [string, string] {
  return [kind === "TTM" ? "Latest" : `FY${String(fiscalYear).slice(-2)}`, monthYear(end)];
}

/** "net_income: includes minority interests" -> "Net income: includes minority interests." */
export function noteText(note: string): string {
  const i = note.indexOf(": ");
  if (i < 0) return note;
  const item = note.slice(0, i);
  return `${ITEM_LABELS.get(item) ?? item}: ${note.slice(i + 2)}.`;
}

const tagText = (t: string | string[] | undefined) => (Array.isArray(t) ? t.join(" and ") : t);

/** Where a statement value comes from, for its tooltip: tag(s) or formula, then any note. */
export function sourceText(src: ItemSource | undefined): string {
  if (!src) return "";
  const parts: string[] = [];
  if (src.tag) parts.push(tagText(src.tag)!);
  if (src.derived) {
    const from = (src.parts ?? []).map((p) => tagText(p.tag) ?? p.derived).filter(Boolean);
    parts.push(src.derived + (from.length ? ` (${from.join(", ")})` : ""));
  }
  if (src.ttm) {
    parts.push(`Sum of the quarters ending ${src.ttm.join(", ")}` +
      (src.derived_quarters ? `; ${src.derived_quarters} derived from year-to-date figures` : ""));
  }
  if (src.as_of) parts.push(`Cover page, as of ${src.as_of}`);
  if (src.note) parts.push(`Note: ${src.note}`);
  return parts.join(". ");
}

/** The SEC folder of a filing, from its accession number. */
export function filingUrl(cik: number, accessionNo: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accessionNo.replaceAll("-", "")}/`;
}
