import type { MetadataRoute } from "next";
import { indexable, siteUrl } from "@/lib/demo";

// The private site (Yahoo data is for personal use) asks every crawler to stay out. The public
// demo (SPEC §5.5) and the public site (PUBLIC_SITE=1) welcome them and point to the sitemap;
// account, admin and API paths stay out of search either way.
export default function robots(): MetadataRoute.Robots {
  if (indexable()) {
    return {
      rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/account", "/notifications", "/auth/", "/login"] },
      sitemap: `${siteUrl()}/sitemap.xml`,
    };
  }
  return { rules: { userAgent: "*", disallow: "/" } };
}
