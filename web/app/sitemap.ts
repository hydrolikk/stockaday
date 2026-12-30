import type { MetadataRoute } from "next";
import { publishedPosts } from "@/lib/blog";
import { sql } from "@/lib/db";
import { indexable, isDemo, siteUrl } from "@/lib/demo";
import { shelves } from "@/lib/lifestyle";

// Read at request time: the build never needs the database.
export const dynamic = "force-dynamic";

// /sitemap.xml (SPEC §5.5, §5.6). The private site lists nothing. The demo lists every stock
// page. The public site lists what a visitor can read without paying: the home page, the blog,
// pricing, the market page, Lifestyle and its categories, the leaderboard, how to delete an account and the legal pages (stock pages are for members, so search engines would only see
// the paywall).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!indexable()) return [];
  const base = siteUrl();
  const pages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: new Date().toISOString().slice(0, 10), changeFrequency: "daily", priority: 1 },
    { url: `${base}/about`, changeFrequency: "monthly" },
    { url: `${base}/market`, changeFrequency: "daily", priority: 0.6 },
    { url: `${base}/disclaimer`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.2 },
  ];
  if (isDemo()) {
    const rows = await sql<{ ticker: string }[]>`
      SELECT ticker FROM securities WHERE is_active ORDER BY ticker`;
    return [
      ...pages,
      { url: `${base}/past-picks`, changeFrequency: "daily" },
      ...rows.map((r) => ({
        url: `${base}/stock/${encodeURIComponent(r.ticker)}`, changeFrequency: "daily" as const,
      })),
    ];
  }
  const [posts, categories] = await Promise.all([publishedPosts(1000), shelves()]);
  return [
    ...pages,
    { url: `${base}/pricing`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/blog`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/lifestyle`, changeFrequency: "weekly", priority: 0.5 },
    ...categories.map((c) => ({ url: `${base}/lifestyle/${c.slug}`, changeFrequency: "weekly" as const, priority: 0.5 })),
    { url: `${base}/leaderboard`, changeFrequency: "daily", priority: 0.5 },
    { url: `${base}/delete-account`, changeFrequency: "yearly", priority: 0.2 },
    ...posts.map((p) => ({
      url: `${base}/blog/${p.slug}`,
      lastModified: p.updatedAt ?? p.publishedAt ?? undefined,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];
}
