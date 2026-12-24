"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accountsSql } from "@/lib/accountsDb";
import { allCategories } from "@/lib/adminLifestyle";
import { type Category, IMAGE_KINDS, type ImageKind, slugFor } from "@/lib/lifestyleRules";
import { getRealViewer } from "@/lib/viewer";

// Editing the Lifestyle page (SPEC §5.10). Every action checks the admin again.
async function requireAdmin(): Promise<void> {
  if (!(await getRealViewer()).admin) throw new Error("Not allowed.");
}

const back = (q: string, id?: number | string) =>
  `/admin/lifestyle?${q}${id ? `#${typeof id === "number" ? "item" : "category"}-${id}` : ""}`;
const order = (v: FormDataEntryValue | null) => Math.max(0, Math.min(9999, Math.trunc(Number(v) || 0)));
/** The database's refusals: unique_violation and foreign_key_violation. */
const refused = (e: unknown, code: "23505" | "23503") => (e as { code?: string }).code === code;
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
  return {
    title, url, coverUrl, position: order(form.get("position")),
    subtitle: line(form.get("subtitle"), 120),
    note: line(form.get("note"), 300),
    visible: form.get("visible") === "on",
  };
}

function refresh() {
  revalidatePath("/lifestyle");
  revalidatePath("/lifestyle/[category]", "page");
  revalidatePath("/admin/lifestyle");
}

export async function addItem(form: FormData): Promise<void> {
  await requireAdmin();
  const category = String(form.get("category"));
  if (!(await allCategories()).list.some((c) => c.slug === category)) redirect(back("error=category"));
  const f = readFields(form);
  if (typeof f === "string") redirect(back(`error=${f}`, category));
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
  const category = String(form.get("category"));
  if (!(await allCategories()).list.some((c) => c.slug === category)) redirect(back("error=category", id));
  await accountsSql()`
    UPDATE lifestyle_items SET category = ${category}, title = ${f.title}, subtitle = ${f.subtitle}, note = ${f.note}, url = ${f.url},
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

/** Reads and checks a category's form; returns an error code instead when something is wrong. */
function readCategory(form: FormData): Omit<Category, "slug"> | string {
  const name = line(form.get("name"), 40);
  if (!slugFor(name)) return "name";
  const image = String(form.get("image")) as ImageKind;
  if (!IMAGE_KINDS.includes(image)) return "image";
  return {
    name, image, position: order(form.get("position")),
    intro: line(form.get("intro"), 160),
    button: line(form.get("button"), 24) || "Shop",
  };
}

export async function addCategory(form: FormData): Promise<void> {
  await requireAdmin();
  const c = readCategory(form);
  if (typeof c === "string") redirect(back(`error=${c}`));
  const slug = slugFor(c.name);
  try {
    await accountsSql()`
      INSERT INTO lifestyle_categories (slug, name, intro, button, image, position)
      VALUES (${slug}, ${c.name}, ${c.intro}, ${c.button}, ${c.image}, ${c.position})`;
  } catch (e) {
    if (!refused(e, "23505")) throw e;
    redirect(back("error=exists", slug));
  }
  refresh();
  redirect(back("cadded=1", slug));
}

/** Saves a category. Its address (slug) stays, so links to it keep working. */
export async function saveCategory(form: FormData): Promise<void> {
  await requireAdmin();
  const slug = String(form.get("slug"));
  const c = readCategory(form);
  if (typeof c === "string") redirect(back(`error=${c}`, slug));
  await accountsSql()`
    UPDATE lifestyle_categories SET name = ${c.name}, intro = ${c.intro}, button = ${c.button},
      image = ${c.image}, position = ${c.position}, updated_at = now()
    WHERE slug = ${slug}`;
  refresh();
  redirect(back("csaved=1", slug));
}

/** Deletes an empty category; the database refuses while it has items. */
export async function deleteCategory(form: FormData): Promise<void> {
  await requireAdmin();
  const slug = String(form.get("slug"));
  try {
    await accountsSql()`DELETE FROM lifestyle_categories WHERE slug = ${slug}`;
  } catch (e) {
    if (!refused(e, "23503")) throw e;
    redirect(back("error=notempty", slug));
  }
  refresh();
  redirect(back("cdeleted=1"));
}
