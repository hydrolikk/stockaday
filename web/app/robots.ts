import type { MetadataRoute } from "next";
import { isDemo, siteUrl } from "@/lib/demo";

// Private site (Yahoo data is for personal use): ask every crawler to stay out. The public demo
// (simulated data, SPEC §5.5) welcomes them and points to its sitemap.
export default function robots(): MetadataRoute.Robots {
  if (isDemo()) {
    return { rules: { userAgent: "*", allow: "/" }, sitemap: `${siteUrl()}/sitemap.xml` };
  }
  return { rules: { userAgent: "*", disallow: "/" } };
}
