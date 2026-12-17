import type { MetadataRoute } from "next";
import { sql } from "@/lib/db";
import { isDemo, siteUrl } from "@/lib/demo";

// Read at request time: the build never needs the database.
export const dynamic = "force-dynamic";

// Only the public demo (SPEC §5.5) is meant to be found: the private site lists nothing.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isDemo()) return [];
  const base = siteUrl();
  const rows = await sql<{ ticker: string }[]>`
    SELECT ticker FROM securities WHERE is_active ORDER BY ticker`;
  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/past-picks`, changeFrequency: "daily" },
    { url: `${base}/about`, changeFrequency: "monthly" },
    ...rows.map((r) => ({
      url: `${base}/stock/${encodeURIComponent(r.ticker)}`, changeFrequency: "daily" as const,
    })),
  ];
}
