"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

// Steps the header takes, in order, when its row doesn't fit (SPEC §5.6): hide the theme
// label, turn the Past picks, Watchlist and Leaderboard links into icons, hide the "Stock A Day" name, then put the
// search on its own row as phones do.
// The search box shrinks with the window before any of these. Measured, not guessed from
// breakpoints, so it holds for every set of links (visitor, member, admin) and any font.
const STEPS = ["", "label", "label board", "label board name", "label board name stack"];

export function HeaderFit({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      for (const step of STEPS) {
        el.dataset.hide = step;
        if (step.endsWith("stack") || el.scrollWidth <= el.clientWidth) return;
      }
    };
    fit();
    let width = el.clientWidth;
    let navWidth = 0;
    const ro = new ResizeObserver(() => {
      const nav = el.querySelector("nav")?.scrollWidth ?? 0;
      if (el.clientWidth === width && nav === navWidth) return;
      fit();
      width = el.clientWidth;
      navWidth = el.querySelector("nav")?.scrollWidth ?? 0;
    });
    ro.observe(el);
    const nav = el.querySelector("nav");
    if (nav) ro.observe(nav);
    return () => ro.disconnect();
  }, []);
  return <div ref={ref} className={className} data-testid="header-row">{children}</div>;
}
