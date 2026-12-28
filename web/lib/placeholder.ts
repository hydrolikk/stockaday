// What the loading placeholder draws for the page a link leads to (SPEC §5.4): the rough shape of
// that page, at its own column width, so little moves when the page arrives.
export type Placeholder = { kind: "stock" | "cards" | "rows" | "text"; width?: number };

/** The path of an internal link, without its query or fragment. */
export function pathOf(href: string): string {
  return href.split(/[?#]/, 1)[0] || "/";
}

/** The placeholder of a path; null for the pages without the site's header (log in, register). */
export function placeholderFor(path: string): Placeholder | null {
  const under = (base: string) => path === base || path.startsWith(`${base}/`);
  if (path === "/" || under("/stock")) return { kind: "stock" };
  if (under("/auth") || under("/login")) return null;
  if (under("/lifestyle")) return { kind: "cards" };
  if (path === "/blog") return { kind: "rows", width: 720 };
  if (under("/blog")) return { kind: "text", width: 720 };
  if (under("/pricing")) return { kind: "text", width: 640 };
  if (["/market", "/leaderboard", "/screener", "/watchlist", "/past-picks", "/player", "/notifications", "/admin"].some(under)) return { kind: "rows" };
  return { kind: "text" };
}
