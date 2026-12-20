"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./leaderboard.module.css";

export type TabLink = { tab: string; label: string; href: string };

/**
 * The 1 week / 90 days / XP switch and the content under it. A pill slides to the tab clicked at
 * once, the old content fades back while the new board loads, and the new one fades in. Plain
 * links underneath: it works without JavaScript; prefers-reduced-motion turns the motion off.
 */
export function BoardTabs({ tabs, active, children }: { tabs: TabLink[]; active: string; children: ReactNode }) {
  const [chosen, setChosen] = useState(active);
  const [shown, setShown] = useState(active); // the tab whose content is on screen
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number; moved: boolean } | null>(null);

  // A new board arrived (or the back button changed it): follow it.
  if (active !== shown) {
    setShown(active);
    setChosen(active);
  }

  useLayoutEffect(() => {
    const place = () => {
      const el = nav.current?.querySelector<HTMLElement>(`[data-tab="${chosen}"]`);
      if (!el) return;
      setPill((p) => ({ left: el.offsetLeft, width: el.offsetWidth, moved: p !== null }));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [chosen]);

  const loading = chosen !== active;
  return (
    <>
      <nav ref={nav} className={styles.tabs} aria-label="Board" data-testid="horizon-tabs">
        {pill && (
          <span
            aria-hidden className={styles.tabPill} data-testid="tab-pill"
            style={{ transform: `translateX(${pill.left}px)`, width: pill.width, transition: pill.moved ? undefined : "none" }}
          />
        )}
        {tabs.map((t) => (
          <Link
            key={t.tab} href={t.href} data-tab={t.tab}
            aria-current={t.tab === active ? "page" : undefined}
            className={t.tab === chosen ? styles.tabOn : styles.tab}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              setChosen(t.tab);
            }}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div key={active} className={`${styles.tabBody} ${loading ? styles.tabLoading : ""}`} aria-busy={loading || undefined}>
        {children}
      </div>
    </>
  );
}
