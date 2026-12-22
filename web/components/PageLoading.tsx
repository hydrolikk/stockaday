"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { type Placeholder, pathOf, placeholderFor } from "@/lib/placeholder";
import { useLoadingTarget } from "./pageLoad";
import styles from "./PageLoading.module.css";

// A page that arrives sooner than this shows no placeholder, so quick ones don't flash.
const DELAY_MS = 120;

/**
 * The loading placeholder (SPEC §5.4): grey shapes of the page to come, under the header, while a
 * link's page is on its way. It covers the old page rather than replacing it, so the page keeps
 * its height and its scroll position: Back returns to the same place, and so does a link that
 * fails. Not Next's loading.tsx, which answers 200 before the page has run: missing stocks must
 * keep their 404 and signed-out visitors their redirect.
 */
export function PageLoading() {
  const target = useLoadingTarget();
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ page: Placeholder; height: number } | null>(null);
  const to = target === null ? null : pathOf(target);

  useEffect(() => {
    if (to === null || to === path) return; // the leaderboard's own tabs have their own fade
    const page = placeholderFor(to);
    if (!page) return;
    const timer = setTimeout(() => {
      const header = box.current?.parentElement;
      if (!header) return;
      const top = header.getBoundingClientRect().bottom + window.scrollY;
      setShown({ page, height: document.documentElement.scrollHeight - top });
    }, DELAY_MS);
    return () => { clearTimeout(timer); setShown(null); };
  }, [to, path]);

  return (
    <div ref={box} className={styles.cover} hidden={!shown} style={shown ? { height: shown.height } : undefined}>
      {shown && (
        <div className={styles.view} data-testid="page-loading" data-kind={shown.page.kind}>
          <p className="visually-hidden" role="status">Loading…</p>
          <div className="container" aria-hidden="true">
            <div className={styles.column} style={{ maxWidth: shown.page.width }}><Shape kind={shown.page.kind} /></div>
          </div>
        </div>
      )}
    </div>
  );
}

const times = (n: number) => Array.from({ length: n }, (_, i) => i);

function Shape({ kind }: { kind: Placeholder["kind"] }) {
  if (kind === "stock") {
    return (
      <>
        <div className={styles.top}>
          <div><i className={styles.title} /><i className={styles.line} /></div>
          <div><i className={styles.price} /><i className={styles.line} /></div>
        </div>
        <i className={styles.chart} />
        <div className={styles.tiles}>{times(8).map((i) => <i key={i} className={styles.tile} />)}</div>
      </>
    );
  }
  return (
    <>
      <i className={styles.title} />
      <i className={styles.intro} />
      {kind === "cards" && <div className={styles.cards}>{times(5).map((i) => <i key={i} className={styles.card} />)}</div>}
      {kind === "rows" && <div className={styles.rows}>{times(9).map((i) => <i key={i} className={styles.row} />)}</div>}
      {kind === "text" && <div className={styles.text}>{times(8).map((i) => <i key={i} className={styles.words} />)}</div>}
    </>
  );
}
