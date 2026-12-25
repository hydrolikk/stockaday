"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import styles from "./SiteHeader.module.css";

// How far this tab has seen the notifications. Going back shows an earlier page as it was, with the
// count it had then: the badge must not come back with it.
let seenThrough = 0;
const listeners = new Set<() => void>();

export function badgeSeen(through: number) {
  seenThrough = Math.max(seenThrough, through);
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The number on the bell. Not on the list's own page, which shows what is new. */
export function BellBadge({ count, newest }: { count: number; newest: number }) {
  const here = usePathname() === "/notifications";
  const seen = useSyncExternalStore(subscribe, () => seenThrough, () => 0);
  if (here || newest <= seen) return null;
  return (
    <span className={styles.badge} data-testid="bell-count">
      {count > 9 ? "9+" : count}<span className="visually-hidden"> new</span>
    </span>
  );
}
