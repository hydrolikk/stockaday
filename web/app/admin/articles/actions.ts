"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accountsSql } from "@/lib/accountsDb";
import { SLUG_RE, slugify } from "@/lib/markdown";
import { getRealViewer } from "@/lib/viewer";

// Writing articles (SPEC §5.7). Every action checks the admin again.
async function requireAdmin(): Promise<void> {
  if (!(await getRealViewer()).admin) throw new Error("Not allowed.");
}

const editor = (id: number, q: string) => `/admin/articles/${id}?${q}`;

function refresh(slug?: string) {
  revalidatePath("/blog");
  if (slug) revalidatePath(`/blog/${slug}`);
  revalidatePath("/admin/articles");
}

export async function createPost(): Promise<void> {
  await requireAdmin();
  const slug = `untitled-${Date.now().toString(36)}`;
  const [row] = await accountsSql()<{ post_id: number }[]>`
    INSERT INTO blog_posts (slug, title) VALUES (${slug}, 'Untitled article') RETURNING post_id`;
  redirect(editor(row.post_id, "created=1"));
}

/** Saves the form; with intent=publish or unpublish it also changes the status. */
export async function savePost(form: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(form.get("id"));
  const intent = String(form.get("intent") ?? "save");
  const title = String(form.get("title") ?? "").trim().replace(/\s+/g, " ");
  const summary = String(form.get("summary") ?? "").trim().replace(/\s+/g, " ");
  const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  const slug = String(form.get("slug") ?? "").trim().toLowerCase() || slugify(title);
  if (!title) redirect(editor(id, "error=title"));
  if (!SLUG_RE.test(slug)) redirect(editor(id, "error=slug"));
  if (intent === "publish" && body.length < 50) redirect(editor(id, "error=body"));
  const sql = accountsSql();
  const clash = await sql`SELECT 1 FROM blog_posts WHERE slug = ${slug} AND post_id <> ${id}`;
  if (clash.length) redirect(editor(id, "error=slug-taken"));
  const [old] = await sql<{ slug: string }[]>`SELECT slug FROM blog_posts WHERE post_id = ${id}`;
  if (!old) redirect("/admin/articles");
  const status = intent === "publish" ? "published" : intent === "unpublish" ? "draft" : null;
  await sql`
    UPDATE blog_posts SET title = ${title}, slug = ${slug}, summary = ${summary}, body = ${body},
      status = coalesce(${status}, status),
      published_at = CASE WHEN ${status} = 'published' THEN coalesce(published_at, now()) ELSE published_at END,
      updated_at = now()
    WHERE post_id = ${id}`;
  refresh(old.slug);
  refresh(slug);
  redirect(editor(id, status === "published" ? "published=1" : status === "draft" ? "unpublished=1" : "saved=1"));
}

export async function deletePost(form: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(form.get("id"));
  const [old] = await accountsSql()<{ slug: string }[]>`
    DELETE FROM blog_posts WHERE post_id = ${id} RETURNING slug`;
  refresh(old?.slug);
  redirect("/admin/articles?deleted=1");
}
