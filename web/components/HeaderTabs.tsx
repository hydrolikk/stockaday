"use client";

import { usePathname } from "next/navigation";
import { useRef } from "react";
import { pathOf } from "@/lib/placeholder";
import { type Tab, activeTab } from "@/lib/tabs";
import { PageLink } from "./PageLink";
import { useLoadingTarget } from "./pageLoad";
import styles from "./SiteHeader.module.css";
import { useStrip } from "./useStrip";

// The header's tab strip (SPEC §5.4): one row that scrolls sideways when the tabs don't fit,
// fading at the edge that has more, with the current page's tab underlined in yellow and
// scrolled into view. Both happen as soon as a tab is clicked, before its page arrives.
export function HeaderTabs({ tabs }: { tabs: Tab[] }) {
  const path = usePathname();
  const current = activeTab(tabs, path);
  const target = useLoadingTarget();
  const marked = target === null ? current : activeTab(tabs, pathOf(target));
  const ref = useRef<HTMLDivElement>(null);

  useStrip(ref, marked);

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
