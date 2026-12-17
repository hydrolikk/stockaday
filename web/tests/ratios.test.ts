import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import copy from "@/lib/ratio-definitions.json";
import {
  type Cell, RATIO_IDS, STATEMENT_ITEMS, cellText, filingUrl, formatItem, formatRatioValue, noteText,
  periodLabel, ratioDef, sourceText, shownGroups,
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
