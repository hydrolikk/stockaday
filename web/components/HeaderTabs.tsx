"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { type Tab, activeTab } from "@/lib/tabs";
import styles from "./SiteHeader.module.css";

// The header's tab strip (SPEC §5.4): one row that scrolls sideways when the tabs don't fit,
// fading at the edge that has more, with the current page's tab underlined in yellow and
// scrolled into view.
export function HeaderTabs({ tabs }: { tabs: Tab[] }) {
  const path = usePathname();
  const current = activeTab(tabs, path);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fade = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      el.dataset.fade = left && right ? "both" : left ? "left" : right ? "right" : "";
    };
    const tab = el.querySelector<HTMLElement>("[aria-current=page]");
    if (tab && (tab.offsetLeft < el.scrollLeft || tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth)) {
      // Centred, by scrolling the strip only (scrollIntoView could move the page too).
      el.scrollLeft = tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
    }
    fade();
    el.addEventListener("scroll", fade, { passive: true });
    const ro = new ResizeObserver(fade);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", fade); ro.disconnect(); };
  }, [current]);

  return (
    <nav aria-label="Site" className={styles.tabs}>
      <div ref={ref} className={`container ${styles.scroller}`} data-testid="header-tabs">
        {tabs.map((t) => (
          <Link
            key={t.href} href={t.href} className={styles.tab} data-testid={t.testId}
            aria-current={t.href === current ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
