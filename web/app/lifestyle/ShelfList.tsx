"use client";

import { useState } from "react";
import { type Shelf, previewItems } from "@/lib/lifestyleRules";
import { ItemImage } from "./ItemImage";
import styles from "./lifestyle.module.css";

/**
 * A category's items: all of them in the admin's order or, on the main page, the first few, those
 * with a picture first. Whether Amazon has a picture is only known once it has answered, so an item
 * whose picture turns out missing gives its place to the next one.
 */
export function ShelfList({ shelf, preview = false }: { shelf: Shelf; preview?: boolean }) {
  const { image, items } = shelf;
  const [missing, setMissing] = useState<ReadonlySet<number>>(
    () => new Set(image === "none" ? [] : items.filter((i) => i.image === null).map((i) => i.id)));
  const miss = (id: number) => setMissing((m) => (m.has(id) ? m : new Set(m).add(id)));
  return (
    <ul className={`${styles.shelf} ${preview ? styles.preview : ""}`}>
      {(preview ? previewItems(items, missing) : items).map((i) => (
        <li key={i.id} className={styles.item} data-testid="lifestyle-item">
          {image !== "none" && (
            <ItemImage item={i} kind={image} missing={missing.has(i.id)} eager={preview} onMissing={() => miss(i.id)} />
          )}
          {i.subtitle && <p className={styles.subtitle}>{i.subtitle}</p>}
          <h3 className={styles.title}>{i.title}</h3>
          {/* Beside a picture, the note waits for the category's own page. */}
          {i.note && (!preview || image === "none") && <p className={styles.note}>{i.note}</p>}
          {/* The link covers the whole item, picture included (::after). */}
          <a className={styles.button} href={i.href} target="_blank" rel="sponsored noopener">
            <span>
              {shelf.button} on {i.shop}<span aria-hidden="true">{"\u00a0"}↗</span>
              <span className="visually-hidden">: {i.title} (opens in a new tab)</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
