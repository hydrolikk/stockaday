import { describe, expect, it } from "vitest";
import { daysLeft, parseSeason, season, seasonOf, seasonsUpTo } from "@/lib/seasons";

describe("seasons", () => {
  it("are calendar quarters", () => {
    expect(season(2027, 1)).toEqual({ key: "2027-q1", label: "Q1 2027", start: "2027-01-01", end: "2027-03-31" });
    expect(season(2027, 2)).toMatchObject({ start: "2027-04-01", end: "2027-06-30" });
    expect(season(2027, 3)).toMatchObject({ start: "2027-07-01", end: "2027-09-30" });
    expect(season(2026, 4)).toMatchObject({ start: "2026-10-01", end: "2026-12-31" });
  });

  it("finds the season of a date", () => {
    expect(seasonOf("2027-01-01").key).toBe("2027-q1");
    expect(seasonOf("2027-03-31").key).toBe("2027-q1");
    expect(seasonOf("2027-04-01").key).toBe("2027-q2");
    expect(seasonOf("2026-12-19").key).toBe("2026-q4");
  });

  it("parses ?s=, refusing seasons before the first and after today's", () => {
    expect(parseSeason("2027-q1", "2027-02-10")?.label).toBe("Q1 2027");
    expect(parseSeason("2026-q4", "2027-02-10")?.label).toBe("Q4 2026");
    expect(parseSeason("2026-q3", "2027-02-10")).toBeNull();
    expect(parseSeason("2027-q2", "2027-02-10")).toBeNull();
    expect(parseSeason("all", "2027-02-10")).toBeNull();
    expect(parseSeason(undefined, "2027-02-10")).toBeNull();
    expect(parseSeason("2027-q5", "2027-02-10")).toBeNull();
  });

  it("lists the seasons so far, newest first", () => {
    expect(seasonsUpTo("2026-12-19").map((s) => s.key)).toEqual(["2026-q4"]);
    expect(seasonsUpTo("2028-01-05").map((s) => s.key)).toEqual([
      "2028-q1", "2027-q4", "2027-q3", "2027-q2", "2027-q1", "2026-q4",
    ]);
  });

  it("counts the days left, the last day included", () => {
    expect(daysLeft(season(2027, 1), "2027-03-31")).toBe(1);
    expect(daysLeft(season(2027, 1), "2027-03-01")).toBe(31);
    expect(daysLeft(season(2027, 1), "2027-04-02")).toBe(0);
  });
});
