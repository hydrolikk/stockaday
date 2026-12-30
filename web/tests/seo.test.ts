import { afterEach, describe, expect, it, vi } from "vitest";
import { articleJsonLd, homeMetadata, llmsText, membersOnly, siteJsonLd } from "@/lib/seo";

afterEach(() => vi.unstubAllEnvs());

function env(demo: string, open: string) {
  vi.stubEnv("DEMO_MODE", demo);
  vi.stubEnv("PUBLIC_SITE", open);
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
}
const KO = { ticker: "KO", securityName: "Coca-Cola Company (The) Common Stock" };

describe("what search engines and AI assistants read", () => {
  it("names the site in the homepage's title and today's stock in its description", () => {
    env("", "1");
    const m = homeMetadata(KO);
    expect(m.title).toEqual({ absolute: "Stock A Day: one stock a day, explained" });
    expect(m.description).toMatch(/^Today: .*Coca-Cola.*\(KO\)\. One NYSE or Nasdaq stock a day/);
    expect(m.alternates).toEqual({ canonical: "/" });
    expect(homeMetadata(null).description).toBeUndefined(); // the site's own is used
  });

  it("keeps members' pages out of search, except on the demo", () => {
    env("", "1");
    expect(membersOnly()).toEqual({ robots: { index: false, follow: true } });
    env("", "");
    expect(membersOnly()).toEqual({ robots: { index: false, follow: false } });
    env("1", "");
    expect(membersOnly()).toEqual({});
  });

  it("describes the site and an article in schema.org terms", () => {
    env("", "1");
    expect(siteJsonLd()["@graph"].map((x) => [x["@type"], x.name, x.url])).toEqual([
      ["Organization", "Stock A Day", "https://stockaday.app/"], ["WebSite", "Stock A Day", "https://stockaday.app/"],
    ]);
    const a = articleJsonLd({ slug: "a-week", title: "A week", summary: "S", publishedAt: "2026-12-12T10:00:00.000Z", updatedAt: "2026-12-13T10:00:00.000Z" });
    expect(a).toMatchObject({
      headline: "A week", mainEntityOfPage: "https://stockaday.app/blog/a-week", image: "https://stockaday.app/og.png",
      datePublished: "2026-12-12T10:00:00.000Z",
    });
  });

  it("lists open pages and articles in llms.txt, one line each", () => {
    env("", "1");
    const text = llmsText([{ slug: "a-week", title: "A [big]\nweek", summary: "Two\nlines" }]);
    expect(text).toContain("- [A big week](https://stockaday.app/blog/a-week): Two lines\n");
    expect(text).toContain("(https://stockaday.app/market)");
    expect(text).not.toContain("/stock/");
    expect(llmsText([])).not.toContain("## Articles");
  });
});
