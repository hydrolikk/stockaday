import "server-only";
import type postgres from "postgres";
import { cache } from "react";
import { affiliateIds, affiliateUrl, shopName } from "./affiliate";
import { coverUrl } from "./covers";
import { sql } from "./db";
import type { Category, Shelf } from "./lifestyleRules";

// The Lifestyle page's categories and items (SPEC §5.10). The page reads them like all public
// data, through web_ro; the admin reads and writes them through web_app (lib/adminLifestyle.ts).

export interface LifestyleItem {
  id: number;
  category: string;
  title: string;
  subtitle: string;
  note: string;
  url: string | null;
  coverUrl: string | null;
  position: number;
  visible: boolean;
}

export type ItemRow = {
  item_id: number; category: string; title: string; subtitle: string; note: string;
  url: string | null; cover_url: string | null; position: number; visible: boolean;
};

export const ITEM_COLUMNS = "item_id, category, title, subtitle, note, url, cover_url, position, visible";

export const toItem = (r: ItemRow): LifestyleItem => ({
  id: r.item_id, category: r.category, title: r.title, subtitle: r.subtitle, note: r.note,
  url: r.url, coverUrl: r.cover_url, position: r.position, visible: r.visible,
});

// The site deploys before the nightly run applies migration 0033. Until then: the three groups the
// items had, not editable.
const BEFORE_0033: Category[] = [
  { slug: "books", name: "Books", intro: "On markets, money and the people behind them.", button: "Buy", image: "cover", position: 1 },
  { slug: "vests", name: "Clothing", intro: "The sleeveless layer of finance, by brand.", button: "Shop", image: "photo", position: 2 },
  { slug: "flights", name: "Flights", intro: "To the world’s financial centres.", button: "Find flights", image: "none", position: 3 },
];

/** Every category, in order. `editable` is false before migration 0033. */
export async function categories(db: postgres.Sql = sql): Promise<{ list: Category[]; editable: boolean }> {
  try {
    const list = await db<Category[]>`
      SELECT slug, name, intro, button, image, position FROM lifestyle_categories ORDER BY position, name`;
    return { list: [...list], editable: true };
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return { list: BEFORE_0033, editable: false }; // undefined_table
    throw e;
  }
}

/** What visitors see: each category with its shown items that have a link, in order; none is empty. */
export const shelves = cache(async (): Promise<Shelf[]> => {
  const [{ list }, rows] = await Promise.all([
    categories(),
    sql.unsafe<ItemRow[]>(
      `SELECT ${ITEM_COLUMNS} FROM lifestyle_items WHERE visible AND url IS NOT NULL
       ORDER BY position, item_id`),
  ]);
  const ids = affiliateIds();
  return list.map((c) => ({
    ...c,
    items: rows.map(toItem).filter((i) => i.category === c.slug).flatMap((i) => {
      const href = affiliateUrl(i.url, ids);
      if (href === null) return [];
      return [{
        id: i.id, title: i.title, subtitle: i.subtitle, note: i.note, href, shop: shopName(href),
        image: c.image === "none" ? null : coverUrl(i),
      }];
    }),
  })).filter((c) => c.items.length > 0);
});
