import type { Metadata } from "next";
import { indexable, isDemo, siteUrl } from "./demo";
import { companyName } from "./names";

// What the pages tell search engines, AI assistants and the apps that preview a shared link
// (SPEC §5.8). Pure apart from the environment, unit-tested.

export const SITE_NAME = "Stock A Day";
export const SITE_DESCRIPTION =
  "One NYSE or Nasdaq stock a day, explained in plain words: its price, financials, key ratios, insider trades and news. Free to read, for information only.";

const PICTURE = { url: "/og.png", width: 1200, height: 630, alt: "Stock A Day: one stock a day, explained" };

/** The preview of a shared link. A page that sets its own must start from this: Next.js doesn't merge them. */
export const OPEN_GRAPH = { siteName: SITE_NAME, type: "website", locale: "en_US", images: [PICTURE] } satisfies Metadata["openGraph"];

/** A page's address without its options, so copies (other hosts, "?sort=") count as one page. */
export const canonical = (path: string): Metadata["alternates"] => ({ canonical: path });

/**
 * For pages that show visitors only the membership offer: thousands of near-empty copies would
 * drag the rest of the site down. The demo shows them in full.
 */
export function membersOnly(): Pick<Metadata, "robots"> {
  return isDemo() ? {} : { robots: { index: false, follow: indexable() } };
}

/** The homepage's: the title stays the same every day, the description names today's stock. */
export function homeMetadata(stock: { ticker: string; securityName: string } | null): Metadata {
  return {
    ...(isDemo() ? { title: "Stock of the day" } : { title: { absolute: `${SITE_NAME}: one stock a day, explained` } }),
    ...(stock && !isDemo() ? {
      description: `Today: ${companyName(stock.securityName)} (${stock.ticker}). ${SITE_DESCRIPTION}`,
    } : {}),
    alternates: canonical("/"),
  };
}

/** Who we are, in schema.org terms: the site's name in results comes from this. */
export function siteJsonLd() {
  const url = `${siteUrl()}/`;
  const id = `${url}#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": id, name: SITE_NAME, url, logo: `${url}apple-icon.png` },
      {
        "@type": "WebSite", "@id": `${url}#website`, name: SITE_NAME, alternateName: ["stockaday", "stockaday.app"],
        url, description: SITE_DESCRIPTION, inLanguage: "en", publisher: { "@id": id },
      },
    ],
  };
}

type PostFacts = { slug: string; title: string; summary: string; publishedAt: string | null; updatedAt: string };

export function articleJsonLd(post: PostFacts) {
  const url = `${siteUrl()}/blog/${post.slug}`;
  const us = { "@type": "Organization", name: SITE_NAME, url: `${siteUrl()}/`, logo: `${siteUrl()}/apple-icon.png` };
  return {
    "@context": "https://schema.org", "@type": "Article", headline: post.title, description: post.summary,
    datePublished: post.publishedAt, dateModified: post.updatedAt, inLanguage: "en",
    mainEntityOfPage: url, image: `${siteUrl()}${PICTURE.url}`, author: us, publisher: us,
  };
}

/** /llms.txt: a short guide for AI assistants (llmstxt.org), with links to the pages open to everyone. */
export function llmsText(posts: Pick<PostFacts, "slug" | "title" | "summary">[]): string {
  const base = siteUrl();
  const line = (s: string) => s.replace(/\s+/g, " ").trim();
  const link = (title: string, path: string, about: string) =>
    `- [${line(title).replace(/[[\]]/g, "")}](${base}${path})${about ? `: ${line(about)}` : ""}`;
  return [
    `# ${SITE_NAME}`, "", `> ${SITE_DESCRIPTION}`, "",
    "A new stock is shown every day at midnight UTC. Players guess whether it will rise or fall. Nothing on the site is investment advice.",
    "", "## Pages", "",
    link("Stock of the day", "/", "today's stock: price, financials, ratios, insider trades and news"),
    link("The market", "/market", "how many stocks are rising, and which sectors lead"),
    link("The week in stocks", "/blog", "a weekly article on a few of the stocks of the day"),
    link("Leaderboard", "/leaderboard", "who guesses best"),
    link("How the analytics are calculated", "/about", "every ratio and measure, with its formula"),
    link("Membership", "/pricing", "what is free and what members get"),
    link("Not investment advice", "/disclaimer", "the limits of the data"),
    ...(posts.length ? ["", "## Articles", "", ...posts.map((p) => link(p.title, `/blog/${p.slug}`, p.summary))] : []),
    "",
  ].join("\n");
}
