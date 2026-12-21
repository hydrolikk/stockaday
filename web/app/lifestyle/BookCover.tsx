"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./lifestyle.module.css";

/**
 * A book's cover, or a plain one with its title when there is no image. Amazon answers an
 * unknown product with a 1×1 pixel instead of an error, so a tiny image counts as missing too.
 */
export function BookCover({ src, title, author }: { src: string | null; title: string; author: string }) {
  const [failed, setFailed] = useState(!src);
  const ref = useRef<HTMLImageElement>(null);
  const check = (img: HTMLImageElement) => {
    if (img.naturalWidth <= 2) setFailed(true);
  };
  // The image can finish loading before React attaches onLoad.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete) check(img);
  }, []);
  return (
    <div className={styles.cover} data-testid="book-cover" data-cover={failed ? "fallback" : "image"}>
      {failed ? (
        <div className={styles.coverFallback} aria-hidden="true">
          <span className={styles.coverTitle}>{title}</span>
          {author && <span className={styles.coverAuthor}>{author}</span>}
        </div>
      ) : (
        // Covers come from the shop's image server, in many sizes; next/image would proxy them.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={ref} src={src!} alt={`Cover of ${title}`} loading="lazy" decoding="async"
          referrerPolicy="no-referrer" onLoad={(e) => check(e.currentTarget)}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
