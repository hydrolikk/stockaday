import "server-only";
import { sql } from "./db";

// The Lifestyle list (SPEC §5.10). The page reads it like all public data, through web_ro;
// the admin reads and writes it through web_app (lib/adminLifestyle.ts).
export const CATEGORIES = ["books", "vests", "flights"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, { title: string; intro: string; button: string }> = {
  books: { title: "Reading list", intro: "Books on markets, money and the people behind them.", button: "Buy" },
  vests: { title: "The vest", intro: "The sleeveless layer of finance, by brand.", button: "Shop" },
  flights: { title: "Money destinations", intro: "Flights to the world’s financial centres.", button: "Find flights" },
};

export interface LifestyleItem {
  id: number;
  category: Category;
  title: string;
  subtitle: string;
  note: string;
  url: string | null;
  coverUrl: string | null;
  position: number;
  visible: boolean;
}

export type ItemRow = {
  item_id: number; category: Category; title: string; subtitle: string; note: string;
  url: string | null; cover_url: string | null; position: number; visible: boolean;
};

export const ITEM_COLUMNS = "item_id, category, title, subtitle, note, url, cover_url, position, visible";

export const toItem = (r: ItemRow): LifestyleItem => ({
  id: r.item_id, category: r.category, title: r.title, subtitle: r.subtitle, note: r.note,
  url: r.url, coverUrl: r.cover_url, position: r.position, visible: r.visible,
});

/** What visitors see: shown items that have a link, in order. */
export async function visibleItems(): Promise<LifestyleItem[]> {
  const rows = await sql.unsafe<ItemRow[]>(
    `SELECT ${ITEM_COLUMNS} FROM lifestyle_items WHERE visible AND url IS NOT NULL
     ORDER BY category, position, item_id`);
  return rows.map(toItem);
}
