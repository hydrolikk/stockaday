import { describe, expect, it } from "vitest";
import { type Tab, activeTab } from "@/lib/tabs";

const TABS: Tab[] = [
  { href: "/", label: "Today" }, { href: "/past-picks", label: "Archive" }, { href: "/watchlist", label: "Watchlist" },
  { href: "/leaderboard", label: "Leaderboard" }, { href: "/market", label: "Market" }, { href: "/blog", label: "Blog" },
];

describe("activeTab", () => {
  it("marks Today on the homepage only", () => {
    expect(activeTab(TABS, "/")).toBe("/");
    expect(activeTab(TABS, "")).toBe("/");
    expect(activeTab(TABS, "/about")).toBeNull();
  });

  it("marks a tab on its page and the pages under it", () => {
    expect(activeTab(TABS, "/past-picks")).toBe("/past-picks");
    expect(activeTab(TABS, "/blog/staples-steady")).toBe("/blog");
    expect(activeTab(TABS, "/leaderboard/join/abc")).toBe("/leaderboard");
    expect(activeTab(TABS, "/blogger")).toBeNull();
  });

  it("puts player profiles under the leaderboard, when there is one", () => {
    expect(activeTab(TABS, "/player/7")).toBe("/leaderboard");
    expect(activeTab(TABS.filter((t) => t.href !== "/leaderboard"), "/player/7")).toBeNull();
  });

  it("leaves stock pages unmarked", () => {
    expect(activeTab(TABS, "/stock/KO")).toBeNull();
  });
});
