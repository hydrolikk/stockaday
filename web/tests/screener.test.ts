import { describe, expect, it } from "vitest";
import {
  EMPTY, FILTERS, PAGE_SIZE, PRESETS, type Rule, SORTS, buyersText, capText, filterCount, matchText, pageCount, parseScreen, pastText,
  peText, presetOf, rulesOf, screenHref, swingsText, trendText,
} from "@/lib/screener";
import { factorWords } from "@/lib/scores";

const SECTORS = ["Energy", "Technology"];
const parse = (query: string) => {
  const params: Record<string, string | string[]> = {};
  for (const [k, v] of new URLSearchParams(query)) {
    const had = params[k];
    params[k] = had === undefined ? v : [had, v].flat();
  }
  return parseScreen(params, SECTORS);
};
const passes = (rule: Rule, v: number) =>
  !("is" in rule) && (rule.from === undefined || v >= rule.from) && (rule.below === undefined || v < rule.below)
  && (rule.upTo === undefined || v <= rule.upTo);

describe("the address of a screen", () => {
  it("is empty for the empty screen", () => {
    expect(screenHref(EMPTY)).toBe("/screener");
    expect(parse("")).toEqual(EMPTY);
  });

  it("comes back as it was", () => {
    const s = {
      sector: "Technology", choices: { size: "mid", swings: "calm", insiders: "2" }, thin: true, sort: "pe" as const, page: 3,
    };
    expect(screenHref(s)).toBe("/screener?sector=Technology&size=mid&swings=calm&insiders=2&thin=1&sort=pe&page=3");
    expect(parse(screenHref(s).split("?")[1])).toEqual(s);
  });

  it("ignores what it doesn't know", () => {
    expect(parse("size=huge&sector=Banks'--&sort=price&thin=yes&page=0&other=1&strength=constructor")).toEqual(EMPTY);
    for (const page of ["-1", "1.5", "1e3", "99999", "abc", "%00", ""]) expect(parse(`page=${page}`).page, page).toBe(1);
  });

  it("takes the first of a repeated choice", () => {
    expect(parse("size=mid&size=large").choices).toEqual({ size: "mid" });
  });
});

describe("the filters", () => {
  it("have ranges that meet, without a gap or an overlap", () => {
    const samples = [0, 1, 14.99, 15, 24.99, 25, 74.99, 75, 100, 0.29999, 0.3, 0.6, 3e8 - 1, 3e8, 2e9, 1e10, 3e12];
    for (const f of FILTERS.filter((x) => ["size", "pe", "past", "swings"].includes(x.key))) {
      for (const v of samples) {
        expect(f.options.filter((o) => passes(o.rule, v)).length, `${f.key} ${v}`).toBe(1);
      }
    }
  });

  it("use the stock page's words for the trend", () => {
    const trend = FILTERS.find((f) => f.key === "trend")!;
    const found = (v: number) => trend.options.filter((o) => passes(o.rule, v)).map((o) => o.value);
    for (let p = 0; p <= 1000; p++) {
      expect(found(p / 10), `${p / 10}`).toEqual({
        "Top 20%": ["top20", "top40"], "Above middle": ["top40"], Middle: [], "Below middle": ["bottom40"],
        "Bottom 20%": ["bottom40", "bottom20"],
      }[factorWords(p / 10)]);
    }
  });

  it("turn into rules on their column", () => {
    expect(rulesOf(parse("sector=Energy&strength=strong&swings=calm"))).toEqual([
      { column: "sector", rule: { is: "Energy" } },
      { column: "swings", rule: { from: 0, below: 0.3 } },
      { column: "strength", rule: { is: "strong" } },
    ]);
    expect(rulesOf(EMPTY)).toEqual([]);
  });

  it("have keys and values of their own", () => {
    const keys = [...FILTERS.map((f) => f.key), "sector", "thin", "sort", "page"];
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of FILTERS) expect(new Set(f.options.map((o) => o.value)).size).toBe(f.options.length);
    expect(new Set(SORTS.map((s) => s.value)).size).toBe(SORTS.length);
  });
});

describe("the count of filters in use", () => {
  it("counts choices, the sector and the extra stocks, not the order or the page", () => {
    expect(filterCount(EMPTY)).toBe(0);
    expect(filterCount(parse("sort=pe&page=4"))).toBe(0);
    expect(filterCount(parse("sector=Energy&size=mid&thin=1"))).toBe(3);
  });
});

describe("the ready-made screens", () => {
  it("survive the address, so each is a choice the filters know", () => {
    for (const p of PRESETS) {
      const s = parse(screenHref({ choices: p.choices }).split("?")[1]);
      expect(s.choices).toEqual(p.choices);
      expect(presetOf(s)).toBe(p.id);
      expect(presetOf({ ...s, sort: "pe", page: 2 })).toBe(p.id);
    }
  });

  it("are not marked once another filter is added", () => {
    const s = parse(screenHref({ choices: PRESETS[0].choices }).split("?")[1]);
    expect(presetOf({ ...s, sector: "Energy" })).toBeNull();
    expect(presetOf({ ...s, thin: true })).toBeNull();
    expect(presetOf({ ...s, choices: { ...s.choices, size: "large" } })).toBeNull();
    expect(presetOf(EMPTY)).toBeNull();
  });

  it("don't tell anyone to buy or sell", () => {
    for (const p of PRESETS) expect(`${p.label} ${p.text}`).not.toMatch(/\b(buy|sell|best|should|recommend\w*)\b/i);
  });
});

describe("the words", () => {
  it("count the matches and the pages", () => {
    expect([matchText(0), matchText(1), matchText(1234)]).toEqual(["No stock matches", "1 stock matches", "1,234 stocks match"]);
    expect([pageCount(0), pageCount(PAGE_SIZE), pageCount(PAGE_SIZE + 1)]).toEqual([1, 1, 2]);
  });

  it("show a dash for a missing figure", () => {
    expect([capText(null), peText(null), peText(-4), swingsText(null), trendText(null), buyersText(0)]).toEqual(Array(6).fill("—"));
    expect(pastText(null)).toBeNull();
  });

  it("put the figures in the filters' terms", () => {
    expect([capText(3.12e11), peText(27.666), swingsText(0.1886), buyersText(3)]).toEqual(["$312.0B", "27.7", "19%", "3 bought"]);
    expect([pastText(24.9), pastText(25), pastText(75)]).toEqual(["Lower than usual", "About usual", "Higher than usual"]);
  });
});
