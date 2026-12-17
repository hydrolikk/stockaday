// The public demo (SPEC §5.5): the same site, run with DEMO_MODE=1 on its own database of
// fictional companies with simulated prices. No password, open to search engines, and every
// page says the data is simulated. The real site (licensed for personal use only) stays private.
export function isDemo(): boolean {
  return process.env.DEMO_MODE === "1";
}

export const REPO_URL = "https://github.com/hydrolikk/stockaday";

/**
 * Whether search engines may index the site: the demo always, the real site once it opens to
 * the public (PUBLIC_SITE=1, SPEC §5.6). Until then it asks every crawler to stay out.
 */
export function indexable(): boolean {
  return isDemo() || process.env.PUBLIC_SITE === "1";
}

/** The site's public address, for the sitemap and canonical links. */
export function siteUrl(): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (host) return `https://${host}`;
  return isDemo() ? "https://demo.stockaday.app" : "https://stockaday.app";
}
