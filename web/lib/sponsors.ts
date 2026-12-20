// Sponsored cards (SPEC §5.13): one small affiliate card on stock pages and blog articles, for
// visitors without a membership. The tracking links come from env vars (the programs give each
// affiliate their own), so nothing about a program lives in the database or the repo. A card
// shows only when its link is set. "{ticker}" in a link becomes the stock's ticker, for programs
// that allow deep links to a stock's page.

export type SponsorId = "seeking-alpha" | "simply-wall-st";
export type SponsorPlace = "stock" | "blog";

export interface SponsorCard {
  id: SponsorId;
  name: string;
  initials: string;
  color: string;
  title: string;
  text: string;
  cta: string;
  url: string;
}

const ENV: Record<SponsorId, string> = {
  "seeking-alpha": "SEEKING_ALPHA_AFFILIATE_URL",
  "simply-wall-st": "SIMPLY_WALL_ST_AFFILIATE_URL",
};

// Which program a place tries first: Seeking Alpha's research fits a stock's news, Simply Wall
// St's reports fit an article that covers several stocks.
const ORDER: Record<SponsorPlace, SponsorId[]> = {
  stock: ["seeking-alpha", "simply-wall-st"],
  blog: ["simply-wall-st", "seeking-alpha"],
};

function copy(id: SponsorId, place: SponsorPlace, ticker?: string) {
  const subject = place === "stock" && ticker ? ticker : place === "blog" ? "the stocks we covered" : "any stock";
  if (id === "seeking-alpha") {
    return {
      name: "Seeking Alpha", initials: "SA", color: "#e8590c",
      title: `Go deeper on ${subject} with Seeking Alpha Premium`,
      text: "Analyst ratings, quant grades and earnings call transcripts.",
      cta: "Try Premium",
    };
  }
  return {
    name: "Simply Wall St", initials: "SW", color: "#1c7ed6",
    title: `See ${subject} on Simply Wall St`,
    text: "Valuation snowflakes and fair-value estimates in one picture.",
    cta: "See the reports",
  };
}

/** The program's link with the ticker filled in: https only, otherwise null. */
export function sponsorUrl(raw: string | undefined, ticker?: string): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const filled = value.replaceAll("{ticker}", encodeURIComponent(ticker ?? ""));
  try {
    const u = new URL(filled);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Which programs have a link set, for the admin page. */
export function sponsorsSet(env: Record<string, string | undefined> = process.env): Record<SponsorId, boolean> {
  return {
    "seeking-alpha": sponsorUrl(env[ENV["seeking-alpha"]], "KO") !== null,
    "simply-wall-st": sponsorUrl(env[ENV["simply-wall-st"]], "KO") !== null,
  };
}

/** The one card for a place, or null when no program's link is set. */
export function sponsorFor(
  place: SponsorPlace, ticker?: string, env: Record<string, string | undefined> = process.env,
): SponsorCard | null {
  for (const id of ORDER[place]) {
    const url = sponsorUrl(env[ENV[id]], ticker);
    if (url) return { id, url, ...copy(id, place, ticker) };
  }
  return null;
}
