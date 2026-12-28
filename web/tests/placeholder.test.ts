import { describe, expect, it } from "vitest";
import { pathOf, placeholderFor } from "@/lib/placeholder";

describe("pathOf", () => {
  it("drops the query and the fragment", () => {
    expect(pathOf("/leaderboard?h=90&s=2026Q4")).toBe("/leaderboard");
    expect(pathOf("/about#beta")).toBe("/about");
    expect(pathOf("/stock/BRK.B")).toBe("/stock/BRK.B");
    expect(pathOf("/?x=1")).toBe("/");
    expect(pathOf("#top")).toBe("/");
  });
});

describe("placeholderFor", () => {
  it("draws the shape of the page to come", () => {
    expect(placeholderFor("/")?.kind).toBe("stock");
    expect(placeholderFor("/stock/KO")?.kind).toBe("stock");
    expect(placeholderFor("/lifestyle")?.kind).toBe("cards");
    for (const p of ["/market", "/leaderboard", "/watchlist", "/screener", "/past-picks", "/player/12", "/blog", "/admin/users/x"]) {
      expect(placeholderFor(p)?.kind, p).toBe("rows");
    }
    for (const p of ["/blog/staples-steady", "/about", "/account", "/pricing", "/terms"]) {
      expect(placeholderFor(p)?.kind, p).toBe("text");
    }
  });

  it("matches whole path parts, and skips the pages without a header", () => {
    expect(placeholderFor("/marketing")?.kind).toBe("text");
    expect(placeholderFor("/auth/sign-in")).toBeNull();
    expect(placeholderFor("/login")).toBeNull();
  });
});
