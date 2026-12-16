import { describe, expect, it } from "vitest";
import {
  type ChartEvent, eventType, eventsAt, groupEvents, nearestDot, yearsForList,
} from "@/lib/events";
import type { Point } from "@/lib/ranges";

let n = 0;
function ev(session: string, at: string, over: Partial<ChartEvent> = {}): ChartEvent {
  n += 1;
  return {
    id: `e${n}`, kind: "filing", session, at, label: "8-K", title: `Filing ${n}`,
    source: "SEC EDGAR", url: "https://www.sec.gov/x", earnings: false, ...over,
  };
}

// Daily points Mon 5 Oct .. Fri 16 Oct 2026, with no bar on Wed 14 Oct (halted).
const daily: Point[] = ["05", "06", "07", "08", "09", "12", "13", "15", "16"]
  .map((d) => [`2026-10-${d}`, 50]);
// Weekly points: week ends (Fridays).
const weekly: Point[] = [["2026-10-02", 50], ["2026-10-09", 51], ["2026-10-16", 52]];

describe("groupEvents", () => {
  it("groups per session and kind, with a count", () => {
    const g = groupEvents([
      ev("2026-10-06", "2026-10-06T21:00:00Z"),
      ev("2026-10-06", "2026-10-06T11:00:00Z"),
      ev("2026-10-08", "2026-10-08T12:00:00Z"),
    ], daily);
    expect(g.map((x) => [x.time, x.events.length])).toEqual([["2026-10-06", 2], ["2026-10-08", 1]]);
    // oldest first inside a dot
    expect(g[0].events.map((e) => e.at)).toEqual(["2026-10-06T11:00:00Z", "2026-10-06T21:00:00Z"]);
  });

  it("puts news before filings on the same day (so yellow stacks above red)", () => {
    const g = groupEvents([
      ev("2026-10-07", "2026-10-07T12:00:00Z"),
      ev("2026-10-07", "2026-10-07T13:00:00Z", { kind: "news", label: "News" }),
    ], daily);
    expect(g.map((x) => x.id)).toEqual(["news:2026-10-07", "filing:2026-10-07"]);
    expect(eventsAt(g, ["2026-10-07"])).toHaveLength(2);
    expect(eventsAt(g, ["2026-10-07", "2026-10-08"])).toHaveLength(2);
  });

  it("moves an event on a session without a bar to the next bar", () => {
    const g = groupEvents([ev("2026-10-14", "2026-10-14T12:00:00Z")], daily);
    expect(g[0].time).toBe("2026-10-15");
  });

  it("leaves events outside the range off the chart", () => {
    const g = groupEvents([
      ev("2026-10-02", "2026-10-02T12:00:00Z"),
      ev("2026-10-19", "2026-10-19T12:00:00Z"),
    ], daily);
    expect(g).toEqual([]);
    expect(groupEvents([ev("2026-10-06", "2026-10-06T12:00:00Z")], [])).toEqual([]);
  });

  it("groups per week on the weekly range", () => {
    const g = groupEvents([
      ev("2026-10-05", "2026-10-05T12:00:00Z"),
      ev("2026-10-09", "2026-10-09T12:00:00Z"),
      ev("2026-10-12", "2026-10-12T12:00:00Z"),
      ev("2026-10-01", "2026-10-01T12:00:00Z"),
      ev("2026-09-25", "2026-09-25T12:00:00Z"), // the week before the first point
    ], weekly, "weekly");
    expect(g.map((x) => [x.time, x.events.length])).toEqual([
      ["2026-10-02", 1], ["2026-10-09", 2], ["2026-10-16", 1],
    ]);
  });
});

describe("nearestDot", () => {
  const pos = [{ id: "a", x: 100 }, { id: "b", x: 108 }, { id: "c", x: 200 }];
  it("picks the closest dot within the tolerance", () => {
    expect(nearestDot(pos, 103)?.id).toBe("a");
    expect(nearestDot(pos, 106)?.id).toBe("b");
    expect(nearestDot(pos, 150)).toBeNull();
    expect(nearestDot(pos, 211)?.id).toBe("c");
  });
});

describe("yearsForList", () => {
  const years = (list: ReturnType<typeof yearsForList>) =>
    list.map((y) => [y.year, y.open, y.events.map((e) => e.session)]);

  it("groups by calendar year, newest first, with only the newest year open", () => {
    const busy = Array.from({ length: 16 }, (_, i) =>
      ev(`2026-11-${String(i + 1).padStart(2, "0")}`, `2026-11-${String(i + 1).padStart(2, "0")}T12:00:00Z`));
    const list = yearsForList([
      ev("2025-12-11", "2025-12-11T12:00:00Z"),
      ...busy,
      ev("2024-03-01", "2024-03-01T12:00:00Z"),
      ev("2025-01-10", "2025-01-10T12:00:00Z"),
    ]);
    expect(list.map((y) => [y.year, y.open, y.events.length])).toEqual([
      ["2026", true, 16], ["2025", false, 2], ["2024", false, 1],
    ]);
    expect(list[0].events[0].session).toBe("2026-11-16");
    expect(years(list).slice(1)).toEqual([
      ["2025", false, ["2025-12-11", "2025-01-10"]],
      ["2024", false, ["2024-03-01"]],
    ]);
  });

  it("opens the next years too while fewer than 15 rows show (early January)", () => {
    const list = yearsForList([
      ev("2027-01-04", "2027-01-04T12:00:00Z"),
      ...Array.from({ length: 14 }, (_, i) => ev("2026-06-01", `2026-06-01T${String(i).padStart(2, "0")}:00:00Z`)),
      ev("2025-05-05", "2025-05-05T12:00:00Z"),
    ]);
    expect(list.map((y) => [y.year, y.open])).toEqual([["2027", true], ["2026", true], ["2025", false]]);
  });

  it("is empty without events", () => {
    expect(yearsForList([])).toEqual([]);
  });
});

describe("eventType", () => {
  it("labels item 2.02 8-Ks as earnings releases", () => {
    expect(eventType(ev("2026-10-06", "x", { earnings: true }))).toBe("Earnings release");
    expect(eventType(ev("2026-10-06", "x", { label: "10-Q" }))).toBe("10-Q");
  });
});
