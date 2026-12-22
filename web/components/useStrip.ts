"use client";

import { type RefObject, useEffect } from "react";

// The width of the fade at a strip's edges (strip.module.css): an item under it is not in view.
const FADE_PX = 40;

/**
 * For a row that scrolls sideways (strip.module.css): says on data-fade which edges have more, and
 * keeps the item with data-marked in view. `marked` is whatever changes when another item is.
 */
export function useStrip(ref: RefObject<HTMLElement | null>, marked: string | null | undefined) {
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
  }, [ref, marked]);
}
