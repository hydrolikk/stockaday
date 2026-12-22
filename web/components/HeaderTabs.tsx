"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { pathOf } from "@/lib/placeholder";
import { type Tab, activeTab } from "@/lib/tabs";
import { PageLink } from "./PageLink";
import { useLoadingTarget } from "./pageLoad";
import styles from "./SiteHeader.module.css";

// The width of the fade at the strip's edges (SiteHeader.module.css): a tab under it is not in view.
const FADE_PX = 40;

// The header's tab strip (SPEC §5.4): one row that scrolls sideways when the tabs don't fit,
// fading at the edge that has more, with the current page's tab underlined in yellow and
// scrolled into view. Both happen as soon as a tab is clicked, before its page arrives.
export function HeaderTabs({ tabs }: { tabs: Tab[] }) {
  const path = usePathname();
  const current = activeTab(tabs, path);
  const target = useLoadingTarget();
  const marked = target === null ? current : activeTab(tabs, pathOf(target));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fade = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      el.dataset.fade = left && right ? "both" : left ? "left" : right ? "right" : "";
    };
    const tab = el.querySelector<HTMLElement>("[data-marked]");
    if (tab && (tab.offsetLeft < el.scrollLeft + FADE_PX
      || tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth - FADE_PX)) {
      // Centred, by scrolling the strip only (scrollIntoView could move the page too).
      el.scrollLeft = tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
    }
    fade();
    el.addEventListener("scroll", fade, { passive: true });
    const ro = new ResizeObserver(fade);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", fade); ro.disconnect(); };
  }, [marked]);

  return (
    <nav aria-label="Site" className={styles.tabs}>
      <div ref={ref} className={`container ${styles.scroller}`} data-testid="header-tabs">
        {tabs.map((t) => (
          <PageLink
            key={t.href} href={t.href} className={styles.tab} data-testid={t.testId}
            aria-current={t.href === current ? "page" : undefined}
            data-marked={t.href === marked || undefined}
          >
            {t.label}
          </PageLink>
        ))}
      </div>
    </nav>
  );
}
