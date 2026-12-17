// The public demo (SPEC §5.5): the same site, run with DEMO_MODE=1 on its own database of
// fictional companies with simulated prices. No password, open to search engines, and every
// page says the data is simulated. The real site (licensed for personal use only) stays private.
export function isDemo(): boolean {
  return process.env.DEMO_MODE === "1";
}

export const REPO_URL = "https://github.com/hydrolikk/stockaday";

/** The demo's public address, for the sitemap and canonical links. */
export function siteUrl(): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : "https://demo.stockaday.app";
}
