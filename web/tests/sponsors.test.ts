import { describe, expect, it } from "vitest";
import { sponsorFor, sponsorUrl, sponsorsSet } from "@/lib/sponsors";

const SA = "https://example.com/sa?sym={ticker}&aff=1";
const SW = "https://example.com/sw";

describe("sponsorUrl", () => {
  it("fills in the ticker and keeps https only", () => {
    expect(sponsorUrl(SA, "BRK.B")).toBe("https://example.com/sa?sym=BRK.B&aff=1");
    expect(sponsorUrl(" https://example.com/x ", "KO")).toBe("https://example.com/x");
    expect(sponsorUrl("http://example.com/x", "KO")).toBeNull();
    expect(sponsorUrl("not a link", "KO")).toBeNull();
    expect(sponsorUrl("", "KO")).toBeNull();
    expect(sponsorUrl(undefined, "KO")).toBeNull();
  });
});

describe("sponsorFor", () => {
  const both = { SEEKING_ALPHA_AFFILIATE_URL: SA, SIMPLY_WALL_ST_AFFILIATE_URL: SW };

  it("shows nothing until a link is set", () => {
    expect(sponsorFor("stock", "KO", {})).toBeNull();
    expect(sponsorFor("blog", undefined, {})).toBeNull();
  });

  it("puts Seeking Alpha on stock pages and Simply Wall St on articles", () => {
    const stock = sponsorFor("stock", "KO", both)!;
    expect(stock.id).toBe("seeking-alpha");
    expect(stock.title).toBe("Go deeper on KO with Seeking Alpha Premium");
    expect(stock.url).toBe("https://example.com/sa?sym=KO&aff=1");
    const blog = sponsorFor("blog", undefined, both)!;
    expect(blog.id).toBe("simply-wall-st");
    expect(blog.title).toBe("See the stocks we covered on Simply Wall St");
  });

  it("falls back to the other program", () => {
    expect(sponsorFor("stock", "KO", { SIMPLY_WALL_ST_AFFILIATE_URL: SW })!.title).toBe("See KO on Simply Wall St");
    expect(sponsorFor("blog", undefined, { SEEKING_ALPHA_AFFILIATE_URL: SA })!.id).toBe("seeking-alpha");
  });

  it("tells the admin which links are set", () => {
    expect(sponsorsSet({ SEEKING_ALPHA_AFFILIATE_URL: SA })).toEqual({ "seeking-alpha": true, "simply-wall-st": false });
  });
});
