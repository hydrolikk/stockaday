// The addresses of the visit counter, Vercel Web Analytics (SPEC §5.1). Vercel gives each project
// its own, such as /ff5dd103013b7ad7/script.js, in a variable it sets while it builds the site.
// `<Analytics />` reads the same one. The password check lets exactly these through (proxy.ts).
const KEYS = ["scriptSrc", "viewEndpoint", "eventEndpoint", "sessionEndpoint"];
// A folder and a file, so that no setting can open the homepage or a page like /market.
const ADDRESS = /^\/?[\w-]+\/[\w.-]+$/;

export function counterPaths(config: string | undefined): Set<string> {
  let analytics: Record<string, unknown> | undefined;
  try {
    analytics = JSON.parse(config || "{}")?.analytics;
  } catch {} // unreadable: as if unset
  return new Set(KEYS.map((k) => analytics?.[k])
    .filter((v): v is string => typeof v === "string" && ADDRESS.test(v))
    .map((v) => (v.startsWith("/") ? v : `/${v}`)));
}
