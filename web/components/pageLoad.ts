"use client";

import { useEffect, useSyncExternalStore } from "react";

// Which page is being loaded, if any: links and the search say so, the header shows it.
let target: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  target = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Says that `href` is loading for as long as it is given; null once it isn't. */
export function useLoadingPage(href: string | null) {
  useEffect(() => {
    if (!href) return;
    set(href);
    return () => { if (target === href) set(null); };
  }, [href]);
}

/** The link being loaded, or null. */
export function useLoadingTarget(): string | null {
  return useSyncExternalStore(subscribe, () => target, () => null);
}
