// Book covers and vest photos on the Lifestyle page (SPEC §5.10). The browser loads them straight from Amazon's
// image server; the site never fetches them itself.

const AMAZON_HOST = /(^|\.)amazon\.(com|ca|co\.uk|de|fr|it|es|co\.jp|com\.au|in|com\.mx|com\.br|nl|se|sg|ae)$/;

/** The product's ASIN in an Amazon link (/dp/…, /gp/product/…), or null. */
export function amazonAsin(url: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!AMAZON_HOST.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i);
  return m ? m[1].toUpperCase() : null;
}

/** The cover to show: the one the admin pasted, else Amazon's image for the link's ASIN. */
export function coverUrl(item: { url: string | null; coverUrl: string | null }): string | null {
  if (item.coverUrl) return item.coverUrl;
  const asin = amazonAsin(item.url);
  return asin ? `https://m.media-amazon.com/images/P/${asin}.01._SCLZZZZZZZ_SX500_.jpg` : null;
}
