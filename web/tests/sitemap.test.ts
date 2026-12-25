import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ sql: vi.fn(async () => [{ ticker: "KO" }, { ticker: "BRK.B" }]) }));
vi.mock("@/lib/blog", () => ({
  publishedPosts: vi.fn(async () => [
    { slug: "a-week-of-dividends-2026-12-11", updatedAt: "2026-12-13T10:00:00.000Z", publishedAt: "2026-12-12T10:00:00.000Z" },
  ]),
}));
vi.mock("@/lib/lifestyle", () => ({ shelves: vi.fn(async () => [{ slug: "books" }, { slug: "clothing" }]) }));

const { default: sitemap } = await import("@/app/sitemap");

afterEach(() => vi.unstubAllEnvs());

function env(demo: string, open: string) {
  vi.stubEnv("DEMO_MODE", demo);
  vi.stubEnv("PUBLIC_SITE", open);
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
}

describe("sitemap.xml", () => {
  it("is empty on the private site", async () => {
    env("", "");
    expect(await sitemap()).toEqual([]);
  });

  it("lists the free pages and the blog on the public site, not the paywalled stocks", async () => {
    env("", "1");
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toEqual([
      "https://stockaday.app/", "https://stockaday.app/about", "https://stockaday.app/market", "https://stockaday.app/disclaimer",
      "https://stockaday.app/terms", "https://stockaday.app/privacy", "https://stockaday.app/pricing",
      "https://stockaday.app/blog", "https://stockaday.app/lifestyle", "https://stockaday.app/lifestyle/books",
      "https://stockaday.app/lifestyle/clothing", "https://stockaday.app/leaderboard", "https://stockaday.app/delete-account",
      "https://stockaday.app/blog/a-week-of-dividends-2026-12-11",
    ]);
    const post = (await sitemap()).at(-1)!;
    expect(post.lastModified).toBe("2026-12-13T10:00:00.000Z");
  });

  it("lists every stock on the demo", async () => {
    env("1", "");
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain("https://demo.stockaday.app/stock/KO");
    expect(urls).toContain("https://demo.stockaday.app/stock/BRK.B");
    expect(urls).toContain("https://demo.stockaday.app/past-picks");
    expect(urls).not.toContain("https://demo.stockaday.app/blog");
  });
});
