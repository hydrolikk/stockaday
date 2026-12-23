import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import copy from "@/lib/ratio-definitions.json";
import {
  type Cell, RATIO_GROUPS, RATIO_IDS, STATEMENT_ITEMS, cellText, filingUrl, formatItem, formatRatioValue, noteText,
  periodLabel, ratioDef, ratioUnit, sectorStanding, shortPeriodLabel, shortRatioValue, sourceText, shownGroups,
} from "@/lib/ratios";

// The file the Python job reads (jobs/financials/ratios.py checks its ids against it).
const shared = JSON.parse(readFileSync(path.resolve(__dirname, "../../shared/ratios.json"), "utf8"));

describe("ratio definitions", () => {
  it("are the same as shared/ratios.json", () => expect(copy).toEqual(shared));

  it("list 27 ratios in five groups and the statement items", () => {
    expect(RATIO_IDS).toHaveLength(27);
    expect(new Set(RATIO_IDS).size).toBe(27);
    expect(RATIO_IDS.slice(0, 2)).toEqual(["gross_margin", "operating_margin"]);
    expect(STATEMENT_ITEMS.map((i) => i.id)).toContain("inventory_start");
    expect(ratioDef("roe").format).toBe("pct");
  });
});

describe("formats", () => {
  it.each([
    [0.1234, "pct", "12.3%"], [-0.2931, "pct", "−29.3%"], [-0.0001, "pct", "0.0%"],
    [1.2345, "times", "1.23×"], [-2.19, "times", "−2.19×"],
    [91.25, "days", "91 days"], [1, "days", "1 day"], [-3.03, "days", "−3 days"],
    [5, "usd", "$5.00"], [-0.5, "usd", "−$0.50"], [null, "pct", "—"],
  ] as const)("%s as %s", (v, f, want) => expect(formatRatioValue(v, f)).toBe(want));

  it.each([
    [0.7763, "pct", "77.6"], [-0.0001, "pct", "0.0"], [0.9996, "pct", "100"], [-17.168, "pct", "−1717"],
    [-172.355, "pct", "−17K"], [84378.6, "pct", "8.4M"], [1.2345, "times", "1.23"], [9.996, "times", "10.0"],
    [13.67, "times", "13.7"], [195.746, "times", "196"], [-96510, "times", "−97K"], [91.25, "days", "91"],
    [58465.8, "days", "58K"], [-3.9, "usd", "−3.90"], [161.749, "usd", "162"], [null, "pct", "—"],
  ] as const)("%s as %s on a phone: %s", (v, f, want) => expect(shortRatioValue(v, f)).toBe(want));

  it("names the unit once on a phone, unless the name says it", () => {
    expect(["roe", "quick_ratio", "book_value_per_share", "days_sales", "cash_conversion_cycle"].map((id) => ratioUnit(ratioDef(id))))
      .toEqual(["%", null, "$", null, "days"]);
  });

  it.each([
    [14326e6, "revenue", "$14.3B"], [-1133e6, "net_income", "−$1.1B"], [3e6, "debt", "$3.0M"],
    [4.4249e12, "total_assets", "$4.4T"], [950, "cash", "$950"], [4301.9e6, "shares", "4.30B"],
  ] as const)("item %s %s", (v, item, want) => expect(formatItem(v, item)).toBe(want));
});

describe("cells and labels", () => {
  it("explains n/a and n/m", () => {
    expect(cellText([0.2, "ok", null], "pct")).toEqual({ text: "20.0%", why: null });
    expect(cellText([null, "nm", "negative_equity"], "pct")).toEqual({
      text: "n/m", why: "Not meaningful: shareholders' equity is zero or negative." });
    expect(cellText([null, "na", "unclassified"], "times").why).toMatch(/^Not available: the balance sheet/);
    expect(cellText([null, "na", "missing_cost_of_revenue"], "times").why)
      .toBe("Not available: cost of revenue is not reported for this period.");
    expect(cellText([null, "na", "missing_shares"], "usd").why)
      .toBe("Not available: the share count is not reported for this period.");
  });

  it("names the columns", () => {
    expect(periodLabel("TTM", "2026-09-30", 2026)).toEqual(["Latest (TTM)", "12 months to Sep 2026"]);
    expect(periodLabel("FY", "2025-06-30", 2025)).toEqual(["FY2025", "Year to Jun 2025"]);
    expect(shortPeriodLabel("TTM", "2026-09-30", 2026)).toEqual(["Latest", "Sep 2026"]);
    expect(shortPeriodLabel("FY", "2025-06-30", 2025)).toEqual(["FY25", "Jun 2025"]);
  });

  it("writes notes and sources in words", () => {
    expect(noteText("net_income: includes minority interests")).toBe("Net income: includes minority interests.");
    expect(sourceText({ tag: "us-gaap:Revenues", accession_no: "a" })).toBe("us-gaap:Revenues");
    expect(sourceText({
      derived: "revenue − cost_of_revenue",
      parts: [{ tag: "us-gaap:Revenues" }, { tag: "us-gaap:CostOfRevenue" }],
    })).toBe("revenue − cost_of_revenue (us-gaap:Revenues, us-gaap:CostOfRevenue)");
    expect(sourceText({
      tag: ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss"], ttm: ["2025-12-31", "2026-03-31"],
      derived_quarters: 1, note: "includes minority interests",
    })).toBe("us-gaap:NetIncomeLoss and us-gaap:ProfitLoss. Sum of the quarters ending 2025-12-31, "
      + "2026-03-31; 1 derived from year-to-date figures. Note: includes minority interests");
    expect(filingUrl(1001250, "0001001250-25-000099"))
      .toBe("https://www.sec.gov/Archives/edgar/data/1001250/000100125025000099/");
  });
});

describe("shown ratios", () => {
  it("leaves out ratios with no value in any period, and empty groups", () => {
    const na: Cell = [null, "na", "unclassified"];
    const values: Record<string, Cell[]> = Object.fromEntries(RATIO_IDS.map((id) => [id, [na, na]]));
    values.roe = [[0.43, "ok", null], na];
    values.financial_leverage = [na, [null, "nm", "negative_equity"]]; // n/m is a value
    const { groups, hidden } = shownGroups(values);
    expect(groups.map((g) => [g.id, g.ratios.map((r) => r.id)])).toEqual([
      ["profitability", ["roe"]],
      ["financing", ["financial_leverage"]],
    ]);
    expect(hidden).toHaveLength(RATIO_IDS.length - 2);
    expect(hidden).toContain("Current ratio");
  });
});

describe("sectorStanding", () => {
  const def = (id: string) => RATIO_GROUPS.flatMap((g) => g.ratios).find((r) => r.id === id)!;

  it("judges by the better side: higher margins, fewer days", () => {
    expect(sectorStanding(def("net_margin"), [0.05, 40, 92], "Industrials")).toEqual({
      standing: "good",
      text: "Better than most Industrials companies: 92nd percentile in the latest fiscal year, "
        + "where higher is better.",
    });
    expect(sectorStanding(def("days_sales"), [52, 40, 92], "Industrials")?.standing).toBe("bad");
    expect(sectorStanding(def("days_sales"), [52, 40, 10], null)?.text)
      .toMatch(/^Better than most companies in its sector: 10th percentile/);
  });

  it("splits the sector in thirds", () => {
    const st = (p: number) => sectorStanding(def("roe"), [0.1, 40, p], "X")?.standing;
    expect([st(0), st(33.3), st(33.4), st(50), st(66.6), st(66.7), st(100)])
      .toEqual(["bad", "bad", "same", "same", "same", "good", "good"]);
  });

  it("no dot without a better side or a percentile", () => {
    expect(sectorStanding(def("book_value_per_share"), [10, 40, 90], "X")).toBeNull();
    expect(sectorStanding(def("price_to_book"), [2, 40, 90], "X")).toBeNull();
    expect(sectorStanding(def("roe"), [null, 3, null], "X")).toBeNull();
    expect(sectorStanding(def("roe"), undefined, "X")).toBeNull();
  });

  it("every ratio but three has a better side", () => {
    const none = RATIO_GROUPS.flatMap((g) => g.ratios).filter((r) => !r.better).map((r) => r.id);
    expect(none).toEqual(["book_value_per_share", "price_to_book", "days_payable"]);
  });
});
