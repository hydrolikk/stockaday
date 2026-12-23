import "server-only";
import { accountsSql } from "./accountsDb";
import { ITEM_COLUMNS, type ItemRow, type LifestyleItem, categories, toItem } from "./lifestyle";

// Every item, hidden ones included, for /admin/lifestyle (through web_app).
export async function allItems(): Promise<LifestyleItem[]> {
  const rows = await accountsSql().unsafe<ItemRow[]>(
    `SELECT ${ITEM_COLUMNS} FROM lifestyle_items ORDER BY position, item_id`);
  return rows.map(toItem);
}

/** Every category, empty ones included. */
export const allCategories = () => categories(accountsSql());
