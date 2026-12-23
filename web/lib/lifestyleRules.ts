// The Lifestyle page's types and rules (SPEC §5.10), shared by the server and the browser.

/** The picture a category's items have: a tall book cover, a square photo or none. */
export const IMAGE_KINDS = ["cover", "photo", "none"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

export interface Category {
  slug: string;
  name: string;
  intro: string;
  /** What its buttons say before the shop's name: "Buy" on Amazon. */
  button: string;
  image: ImageKind;
  position: number;
}

/** An item as visitors see it. */
export interface ShelfItem {
  id: number;
  title: string;
  subtitle: string;
  note: string;
  href: string;
  shop: string;
  /** The picture's address; null when the category has none or no address is known. */
  image: string | null;
}

export interface Shelf extends Category { items: ShelfItem[] }

/** How many items of a category the main page shows: a row on wide screens, 2 × 2 on phones, where
 *  the last one is hidden (lifestyle.module.css). */
export const PREVIEW = 5;
export const PREVIEW_SMALL = 4;

/** The main page's pick of a category's items: the first ones, those with a picture before those without. */
export function previewItems<T extends { id: number }>(items: T[], missing: ReadonlySet<number>): T[] {
  return [...items.filter((i) => !missing.has(i.id)), ...items.filter((i) => missing.has(i.id))].slice(0, PREVIEW);
}

/** A category's address from its name: "Desk & office" → "desk-office". Empty when nothing is left. */
export function slugFor(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

/** A category's name inside a sentence: "Books" → "books", but "NYC guides" stays. */
export function nameInText(name: string): string {
  return /^\p{Lu}(?!\p{Lu})/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}
