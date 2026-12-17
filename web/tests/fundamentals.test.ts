import { describe, expect, it } from "vitest";
import { type Fundamentals, fundamentalsCells } from "@/lib/fundamentals";

const base: Fundamentals = {
  asOf: "2026-12-11", status: "ok", marketCap: 303_500_000_000, peTtm: 20.76, epsTtm: 3.4,
  epsBasis: "diluted", shares: 4_301_902_335, sharesAsOf: "2026-10-26", reportForm: "10-Q",
  reportFiled: "2026-10-28",
};

describe("fundamentalsCells", () => {
  it("ok", () => {
    const c = fundamentalsCells(base);
    expect(c.marketCap.value).toBe("$303.5B");
    expect(c.marketCap.note).toContain("4.30B shares outstanding (reported as of 26 Oct 2026)");
    expect(c.pe.value).toBe("20.8");
    expect(c.pe.note).toContain("$3.40, diluted");
    expect(c.marketCap.stale || c.pe.stale).toBe(false);
  });

  it("foreign filers and multi-class companies are n/a with a reason", () => {
    const f = fundamentalsCells({ ...base, status: "foreign_filer", marketCap: null, peTtm: null });
    expect([f.marketCap.value, f.pe.value]).toEqual(["n/a", "n/a"]);
    expect(f.marketCap.reason).toBe("Foreign issuer");
    expect(f.pe.note).toMatch(/20-F or 40-F/);
    const m = fundamentalsCells({ ...base, status: "multi_class", marketCap: null, peTtm: null });
    expect(m.marketCap.reason).toBe("Several share classes");
    expect(m.pe.note).toMatch(/one share count per class/);
  });

  it("losses are not meaningful", () => {
    const c = fundamentalsCells({ ...base, status: "negative_eps", epsTtm: -1.2, peTtm: null });
    expect(c.pe.value).toBe("n/m");
    expect(c.pe.note).toContain("($-1.20, diluted)");
    expect(c.marketCap.value).toBe("$303.5B");
  });

  it("stale values are shown with a badge", () => {
    const c = fundamentalsCells({ ...base, status: "stale", reportFiled: "2026-04-01" });
    expect(c.marketCap.stale && c.pe.stale).toBe(true);
    expect(c.pe.note).toContain("filed on 1 Apr 2026, more than 200 days ago");
    const lossy = fundamentalsCells({ ...base, status: "stale", epsTtm: -1, peTtm: null });
    expect(lossy.pe.value).toBe("n/m");
  });

  it("missing data", () => {
    const c = fundamentalsCells({
      ...base, status: "missing", marketCap: null, shares: null, peTtm: null, epsTtm: null,
    });
    expect([c.marketCap.value, c.pe.value]).toEqual(["n/a", "n/a"]);
    expect(c.pe.reason).toBe("No 12-month EPS");
    expect(fundamentalsCells(null).marketCap.value).toBe("—");
  });

  it("flags basic EPS", () => {
    expect(fundamentalsCells({ ...base, epsBasis: "basic" }).pe.reason).toBe("Basic EPS");
  });

  it("Yahoo Finance figures say where they come from", () => {
    const y: Fundamentals = {
      ...base, status: "ok", source: "yahoo", marketCap: 1.2e12, peTtm: 15.04, epsTtm: 35.7,
      epsBasis: null, shares: 2_158_000_000, sharesAsOf: "2026-12-10",
    };
    const c = fundamentalsCells(y);
    expect([c.marketCap.value, c.pe.value]).toEqual(["$1.2T", "15.0"]);
    expect([c.marketCap.reason, c.pe.reason]).toEqual(["Yahoo Finance", "Yahoo Finance"]);
    expect(c.marketCap.note).toContain("last close × 2.16B shares, every share class");
    expect(c.marketCap.note).toContain("(Yahoo figures of 10 Dec 2026)");
    expect(c.pe.note).toContain("($35.70 (Yahoo figures of 10 Dec 2026))");
    const loss = fundamentalsCells({ ...y, status: "negative_eps", epsTtm: -2.26, peTtm: null });
    expect([loss.pe.value, loss.pe.reason]).toEqual(["n/m", "Losses"]);
    expect(loss.pe.note).toContain("from Yahoo Finance");
    const noEps = fundamentalsCells({ ...y, status: "missing", epsTtm: null, peTtm: null });
    expect(noEps.pe.value).toBe("n/a");
    expect(noEps.pe.note).toMatch(/Neither SEC data nor Yahoo Finance/);
  });

  it("rows written before the Yahoo fallback read as SEC", () => {
    expect(base.source).toBeUndefined();
    expect(fundamentalsCells(base).marketCap.reason).toBeUndefined();
  });
});
