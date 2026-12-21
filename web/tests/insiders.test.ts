import { describe, expect, it } from "vitest";
import {
  type InsiderTrade, filingIndexUrl, insiderSentence, ownerName, summarize, tradeValue,
} from "@/lib/insiders";

function trade(over: Partial<InsiderTrade>): InsiderTrade {
  return {
    accessionNo: "0000000001-26-000001", seq: 1, ownerName: "DOE JANE", ownerRole: "Director",
    tradeDate: "2026-11-02", code: "S", shares: 1000, price: 50, sharesAfter: 0,
    planned: false, afterExercise: false, ...over,
  };
}

describe("insider trades", () => {
  it("adds up buyers, sellers and the kinds of sales", () => {
    const s = summarize([
      trade({ code: "P", ownerName: "A", shares: 100, price: 10 }),
      trade({ code: "P", ownerName: "A", shares: 100, price: 20 }),
      trade({ ownerName: "B", shares: 1000, price: 50, planned: true }),
      trade({ ownerName: "C", shares: 2000, price: 50, afterExercise: true }),
      trade({ ownerName: "C", shares: 10, price: null }),
    ]);
    expect(s).toMatchObject({
      buyers: 1, bought: 3000, boughtTrades: 2, sellers: 2, sold: 150000, soldTrades: 3,
      soldPlanned: 50000, soldAfterExercise: 100000,
    });
    expect(tradeValue(trade({ price: null }))).toBeNull();
  });

  it("says it in one sentence, purchases first", () => {
    expect(insiderSentence(summarize([]))).toMatch(/^No open-market purchases or sales/);
    expect(insiderSentence(summarize([
      trade({ code: "P", ownerName: "A", shares: 100_000, price: 15 }),
    ]))).toBe("In the last 12 months, 1 insider bought $1.5M of shares; none sold.");
    expect(insiderSentence(summarize([
      trade({ ownerName: "B", shares: 100_000, price: 50, planned: true }),
      trade({ ownerName: "C", shares: 100_000, price: 30, afterExercise: true }),
    ]))).toBe(
      "In the last 12 months, no insider bought shares on the open market; 2 insiders sold "
      + "$8.0M ($5.0M under pre-arranged plans; $3.0M right after exercising options).",
    );
  });

  it("writes names in title case and links the filing index", () => {
    expect(ownerName("QUINCEY JAMES ROBERT")).toBe("Quincey James Robert");
    expect(ownerName("O'NEIL MARY-ANNE")).toBe("O'Neil Mary-Anne");
    expect(ownerName("BERKSHIRE HATHAWAY INC and 2 others")).toBe("Berkshire Hathaway Inc and 2 others");
    expect(ownerName("DEMO HOLDINGS LLC")).toBe("Demo Holdings LLC");
    expect(filingIndexUrl(21344, "0000021344-26-000177")).toBe(
      "https://www.sec.gov/Archives/edgar/data/21344/000002134426000177/0000021344-26-000177-index.htm",
    );
  });
});
