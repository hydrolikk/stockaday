import { describe, expect, it } from "vitest";
import { sectorCells } from "@/lib/sectors";

const visa = {
  sicCode: 7389, sicDescription: "Services-Business Services, NEC",
  yahooSector: "Financial Services", yahooIndustry: "Credit Services",
};

describe("sectorCells", () => {
  it("shows our SIC-based sector next to Yahoo's", () => {
    const c = sectorCells("Industrials", visa);
    expect([c.sec.value, c.sec.reason]).toEqual([
      "Industrials", "SIC 7389 · Services-Business Services, NEC",
    ]);
    expect(c.sec.note).toMatch(/sector index and sector medians/);
    expect([c.yahoo.value, c.yahoo.reason]).toEqual(["Financial Services", "Credit Services"]);
    expect(c.yahoo.note).toMatch(/not GICS/);
  });

  it("handles what is not fetched yet", () => {
    const none = { sicCode: null, sicDescription: null, yahooSector: null, yahooIndustry: null };
    const c = sectorCells(null, none);
    expect([c.sec.value, c.sec.reason, c.yahoo.value]).toEqual(["—", undefined, "—"]);
    expect(c.yahoo.note).toMatch(/Not fetched from Yahoo/);
    expect(sectorCells("Unclassified", { ...visa, sicCode: 9999, sicDescription: null }).sec.note)
      .toBe("No sector: the company's SEC industry code (SIC 9999) maps to none.");
  });
});
