import { describe, expect, it } from "vitest";
import { rankSearch, tickerQuery, words, type SearchRow } from "@/lib/search";

const row = (ticker: string, name: string, dollarVolume: number | null, active = true): SearchRow =>
  ({ ticker, name, active, delistedOn: active ? null : "2025-06-30", dollarVolume });

const ROWS: SearchRow[] = [
  row("KO", "The Coca-Cola Company", 1.3e9),
  row("KOF", "Coca-Cola Femsa, S.A.B. de C.V.", 4e7),
  row("CCEP", "Coca-Cola Europacific Partners plc", 1.2e8),
  row("K", "Kellanova", 2e8),
  row("KR", "The Kroger Co.", 5e8),
  row("BRK.A", "Berkshire Hathaway Inc.", 2.1e8),
  row("BRK.B", "Berkshire Hathaway Inc.", 1.9e9),
  row("BHE", "Benchmark Electronics, Inc.", 3e7),
  row("OLDCO", "Old Company Inc.", null, false),
  row("OLD", "Olde Bank Corp.", 1e6),
  row("JPM", "JPMorgan Chase & Co.", 2e9),
  row("NSRGY", "Nestlé S.A.", 1e6),
];
const top = (q: string) => rankSearch(ROWS, q).map((r) => r.ticker);

describe("search ranking", () => {
  it("coca: the most traded Coca-Cola first", () => {
    expect(top("coca")).toEqual(["KO", "CCEP", "KOF"]);
    expect(top("Coca-Cola")).toEqual(["KO", "CCEP", "KOF"]);
    expect(top("coca cola fem")).toEqual(["KOF"]);
  });

  it("KO: the exact ticker, then tickers starting with it", () => {
    expect(top("KO")).toEqual(["KO", "KOF"]);
    expect(top("ko")[0]).toBe("KO");
  });

  it("berk: the liquid class first", () => {
    expect(top("berk")).toEqual(["BRK.B", "BRK.A"]);
  });

  it("share-class separators", () => {
    expect(tickerQuery("brk-b")).toBe("BRK.B");
    expect(tickerQuery("brk/b")).toBe("BRK.B");
    expect(tickerQuery("brk b")).toBe("BRK.B");
    expect(tickerQuery(" -/ ")).toBe("");
    expect(top("brk-b")).toEqual(["BRK.B"]);
  });

  it("ticker matches come before name matches", () => {
    expect(top("k")).toEqual(["K", "KO", "KR", "KOF"]);
  });

  it("names match at word starts only", () => {
    expect(top("ola")).toEqual([]);         // inside "Coca-Cola", not a word start
    expect(top("hathaway")).toEqual(["BRK.B", "BRK.A"]);
    expect(top("chase & co")).toEqual(["JPM"]);
    expect(top("chase and")).toEqual(["JPM"]);
    expect(top("nestle")).toEqual(["NSRGY"]);
  });

  it("delisted stocks are included, after active ones in the same tier", () => {
    const r = rankSearch(ROWS, "old");
    expect(r.map((x) => x.ticker)).toEqual(["OLD", "OLDCO"]);
    expect(r[1]).toMatchObject({ active: false, delistedOn: "2025-06-30", href: "/stock/OLDCO" });
  });

  it("at most 8 results; empty or punctuation-only queries return nothing", () => {
    const many = Array.from({ length: 20 }, (_, i) => row(`A${i}`, `Alpha ${i}`, i));
    expect(rankSearch(many, "a")).toHaveLength(8);
    expect(top("")).toEqual([]);
    expect(top("  ")).toEqual([]);
    expect(top("--")).toEqual([]);
  });

  it("normalizes words", () => {
    expect(words("Coca-Cola  Company (The)")).toBe("coca cola company the");
    expect(words("AT&T Inc.")).toBe("at and t inc");
    expect(words("McDonald’s")).toBe("mcdonalds");
  });
});
