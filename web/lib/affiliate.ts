// Affiliate links for the Lifestyle page (SPEC §5.10). The stored link is the plain shop link;
// the tag is added here when the page is shown, so the IDs live in env vars, not the database
// or the repo. A tracking link pasted as is (a CJ or SiteStripe short link) is left alone.

export interface AffiliateIds {
  amazonTag?: string;   // AMAZON_ASSOCIATE_TAG, e.g. "yourtag-20"
  bookingAid?: string;  // BOOKING_AFFILIATE_ID, Booking.com's "aid"
}

export function affiliateIds(env: Record<string, string | undefined> = process.env): AffiliateIds {
  return {
    amazonTag: env.AMAZON_ASSOCIATE_TAG?.trim() || undefined,
    bookingAid: env.BOOKING_AFFILIATE_ID?.trim() || undefined,
  };
}

const isAmazon = (host: string) => /(^|\.)amazon\.(com|ca|co\.uk|de|fr|it|es|co\.jp|com\.au|in|com\.mx|com\.br|nl|se|sg|ae)$/.test(host);
const isBooking = (host: string) => host === "booking.com" || host.endsWith(".booking.com");

/** The link to show: https only, with our tag added for Amazon and Booking.com. Null if unusable. */
export function affiliateUrl(raw: string | null | undefined, ids: AffiliateIds): string | null {
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  if (isAmazon(host) && ids.amazonTag && !u.searchParams.has("tag")) u.searchParams.set("tag", ids.amazonTag);
  if (isBooking(host) && ids.bookingAid && !u.searchParams.has("aid")) u.searchParams.set("aid", ids.bookingAid);
  return u.toString();
}

/** The shop's name for the button: "Amazon", "Booking.com", or its address ("patagonia.com"). */
export function shopName(url: string): string {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  if (isAmazon(host)) return "Amazon";
  if (isBooking(host)) return "Booking.com";
  return host;
}
