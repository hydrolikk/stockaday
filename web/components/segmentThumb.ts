"use client";

import { useLayoutEffect, useRef } from "react";

/** A segmented control's sliding thumb (the chart's type and time-range groups, SPEC §5.3): returns
 *  the ref for the group, and puts the group's `.thumb` child under its pressed button, through the --thumb-x and --thumb-w
 *  variables, and marks the group with data-thumb once placed (the pressed button paints its own
 *  background until then, and wherever the thumb is hidden). Placed again whenever the group or
 *  a button changes size, as when the web font arrives or the screen turns. */
export function useSegmentThumb<T extends HTMLElement>(active: string) {
  const group = useRef<T>(null);
  useLayoutEffect(() => {
    const el = group.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!on || on.offsetWidth === 0) return;
      el.style.setProperty("--thumb-x", `${on.offsetLeft}px`);
      el.style.setProperty("--thumb-w", `${on.offsetWidth}px`);
      el.dataset.thumb = "";
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    el.querySelectorAll("button").forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, [active]);
  return group;
}
