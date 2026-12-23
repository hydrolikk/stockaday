"use client";

import { useEffect, useRef } from "react";
import type { ShelfItem } from "@/lib/lifestyleRules";
import styles from "./lifestyle.module.css";

/**
 * A book's cover or a product's photo, or a plain card with the title when there is none.
 * Amazon answers an unknown product with a 1×1 pixel instead of an error, so a tiny image
 * counts as missing too.
 */
export function ItemImage({ item, kind, missing, eager, onMissing }: {
  item: ShelfItem; kind: "cover" | "photo"; missing: boolean; eager: boolean; onMissing: () => void;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const check = (img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth <= 2) onMissing();
  };
  // The image can finish loading before React attaches onLoad.
  useEffect(() => { check(ref.current); });
  return (
    <div className={`${styles.cover} ${kind === "photo" ? styles.photo : ""}`} data-testid="item-image"
      data-cover={missing ? "fallback" : "image"}>
      {missing || !item.image ? (
        <div className={styles.coverFallback} aria-hidden="true">
          <span className={styles.coverTitle}>{item.title}</span>
          {item.subtitle && <span className={styles.coverAuthor}>{item.subtitle}</span>}
        </div>
      ) : (
        // Images come from the shop's image server, in many sizes; next/image would proxy them.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={ref} src={item.image} alt={`${kind === "cover" ? "Cover" : "Photo"} of ${item.title}`}
          loading={eager ? "eager" : "lazy"} decoding="async"
          referrerPolicy="no-referrer" onLoad={(e) => check(e.currentTarget)} onError={onMissing}
        />
      )}
    </div>
  );
}
