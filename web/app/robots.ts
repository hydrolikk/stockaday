import type { MetadataRoute } from "next";

// Private site (Yahoo data is for personal use): ask every crawler to stay out.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
