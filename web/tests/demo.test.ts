import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import { isDemo, siteUrl } from "@/lib/demo";

afterEach(() => vi.unstubAllEnvs());

describe("demo mode (SPEC §5.5)", () => {
  it("is off unless DEMO_MODE is exactly 1", () => {
    vi.stubEnv("DEMO_MODE", "");
    expect(isDemo()).toBe(false);
    vi.stubEnv("DEMO_MODE", "true");
    expect(isDemo()).toBe(false);
    vi.stubEnv("DEMO_MODE", "1");
    expect(isDemo()).toBe(true);
  });

  it("keeps crawlers out of the private site", () => {
    vi.stubEnv("DEMO_MODE", "");
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("opens the demo to crawlers and lists its sitemap", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "demo.example.com");
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/" },
      sitemap: "https://demo.example.com/sitemap.xml",
    });
  });

  it("falls back to demo.stockaday.app outside Vercel", () => {
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    expect(siteUrl()).toBe("https://demo.stockaday.app");
  });
});
