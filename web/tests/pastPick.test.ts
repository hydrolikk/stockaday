import { describe, expect, it } from "vitest";
import { type PastPick, returnSincePick } from "@/lib/pastPick";

const pick = (o: Partial<PastPick>): PastPick => ({
  date: "2026-12-10", method: "random", stored: true, ticker: "KO",
  securityName: "Coca-Cola Company (The) Common Stock", active: true, delistedOn: null,
  baseDate: "2026-12-09", baseClose: 80, lastDate: "2026-12-11", lastClose: 84, ...o,
});

describe("return since pick", () => {
  it("is close-to-close from the session before the pick", () => {
    expect(returnSincePick(pick({}))).toBeCloseTo(0.05, 12);
  });
  it("is null before any session has closed since the pick", () => {
    expect(returnSincePick(pick({ lastDate: "2026-12-09" }))).toBeNull();
  });
  it("is null without prices", () => {
    expect(returnSincePick(pick({ baseClose: null }))).toBeNull();
    expect(returnSincePick(pick({ lastClose: null, lastDate: null }))).toBeNull();
  });
});
