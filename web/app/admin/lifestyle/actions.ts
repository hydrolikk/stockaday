"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accountsSql } from "@/lib/accountsDb";
import { CATEGORIES, type Category } from "@/lib/lifestyle";
import { getViewer } from "@/lib/viewer";

// Editing the Lifestyle page (SPEC §5.10). Every action checks the admin again.
async function requireAdmin(): Promise<void> {
  if (!(await getViewer()).admin) throw new Error("Not allowed.");
}

const back = (q: string, id?: number) => `/admin/lifestyle?${q}${id ? `#item-${id}` : ""}`;
const line = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

type Fields = {
  title: string; subtitle: string; note: string; url: string | null; coverUrl: string | null;
  position: number; visible: boolean;
};

/** An https:// address, null when empty, or undefined when it is not valid. */
function httpsUrl(v: FormDataEntryValue | null): string | null | undefined {
  const raw = String(v ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Reads and checks the form; returns an error code instead when something is wrong. */
function readFields(form: FormData): Fields | string {
  const title = line(form.get("title"), 120);
  if (!title) return "title";
  const url = httpsUrl(form.get("url"));
  if (url === undefined) return "url";
  const coverUrl = httpsUrl(form.get("cover"));
  if (coverUrl === undefined) return "cover";
  const position = Math.max(0, Math.min(9999, Math.trunc(Number(form.get("position")) || 0)));
  return {
    title, url, coverUrl, position,
    subtitle: line(form.get("subtitle"), 120),
    note: line(form.get("note"), 300),
    visible: form.get("visible") === "on",
  };
}

function refresh() {
  revalidatePath("/lifestyle");
  revalidatePath("/admin/lifestyle");
}

export async function addItem(form: FormData): Promise<void> {
  await requireAdmin();
  const category = String(form.get("category")) as Category;
  if (!CATEGORIES.includes(category)) redirect(back("error=category"));
  const f = readFields(form);
  if (typeof f === "string") redirect(back(`error=${f}&cat=${category}`));
  const [row] = await accountsSql()<{ item_id: number }[]>`
    INSERT INTO lifestyle_items (category, title, subtitle, note, url, cover_url, position, visible)
    VALUES (${category}, ${f.title}, ${f.subtitle}, ${f.note}, ${f.url}, ${f.coverUrl}, ${f.position},
      ${f.visible})
    RETURNING item_id`;
  refresh();
  redirect(back("added=1", row.item_id));
}

export async function saveItem(form: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(form.get("id"));
  const f = readFields(form);
  if (typeof f === "string") redirect(back(`error=${f}`, id));
  await accountsSql()`
    UPDATE lifestyle_items SET title = ${f.title}, subtitle = ${f.subtitle}, note = ${f.note}, url = ${f.url},
      cover_url = ${f.coverUrl},
      position = ${f.position}, visible = ${f.visible}, updated_at = now()
    WHERE item_id = ${id}`;
  refresh();
  redirect(back("saved=1", id));
}

export async function deleteItem(form: FormData): Promise<void> {
  await requireAdmin();
  await accountsSql()`DELETE FROM lifestyle_items WHERE item_id = ${Number(form.get("id"))}`;
  refresh();
  redirect(back("deleted=1"));
}
