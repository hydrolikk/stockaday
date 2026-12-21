// The header's tabs (SPEC §5.4) and which one a page belongs to.
export type Tab = { href: string; label: string; testId?: string };

/** The tab of a path: its own, the leaderboard's for player profiles, none for stock pages. */
export function activeTab(tabs: Tab[], path: string): string | null {
  const at = path === "" ? "/" : path;
  for (const t of tabs) {
    if (t.href === "/" ? at === "/" : at === t.href || at.startsWith(`${t.href}/`)) return t.href;
  }
  if (at.startsWith("/player/") && tabs.some((t) => t.href === "/leaderboard")) return "/leaderboard";
  return null;
}
