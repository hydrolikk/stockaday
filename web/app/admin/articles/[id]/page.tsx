import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { postById } from "@/lib/adminBlog";
import { formatDate } from "@/lib/format";
import { getRealViewer } from "@/lib/viewer";
import { Article } from "../../../blog/Article";
import styles from "../../admin.module.css";
import { deletePost, savePost } from "../actions";
import { DeleteButton } from "../DeleteButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit article · Admin", robots: { index: false } };

const ERRORS: Record<string, string> = {
  title: "The title cannot be empty.",
  slug: "The address may hold only lowercase letters, digits and single hyphens.",
  "slug-taken": "Another article already uses this address.",
  body: "Write the article before publishing it.",
};
const NOTICES: Record<string, string> = {
  saved: "Saved.", published: "Published: the article is live.",
  unpublished: "Unpublished: back to draft.", created: "New draft created.",
};

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export default async function EditArticle({ params, searchParams }: Props) {
  if (!(await getRealViewer()).admin) notFound();
  const post = await postById(Number((await params).id));
  if (!post) notFound();
  const q = await searchParams;
  const error = q.error && Object.hasOwn(ERRORS, q.error) ? ERRORS[q.error] : null;
  const notice = Object.keys(NOTICES).find((k) => q[k]);
  const live = post.status === "published";
  return (
    <>
      <SiteHeader />
      <main className="container">
        <p className={styles.crumbs}>
          <Link href="/admin">Admin</Link> / <Link href="/admin/articles">Articles</Link> / Edit
        </p>
        <div className={styles.titleRow}>
          <h1 className="page-title">Edit article</h1>
          {live && <Link href={`/blog/${post.slug}`}>View on the site →</Link>}
        </div>
        <p className={`muted ${styles.sub}`} data-testid="article-status">
          {live ? `Published ${formatDate(post.publishedAt!.slice(0, 10))}` : "Draft: only admins can see it"}
          {post.weekEnd && ` · covers the week to ${formatDate(post.weekEnd)}`}
          {post.model && " · first draft by AI"}
        </p>
        {error && <p className={styles.flashError} role="alert" data-testid="flash">{error}</p>}
        {!error && notice && <p className={styles.flash} role="status" data-testid="flash">{NOTICES[notice]}</p>}

        <section className="open-section">
          <form action={savePost}>
            <input type="hidden" name="id" value={post.id} />
            <div className={styles.field}>
              <label htmlFor="title">Title</label>
              <input id="title" name="title" defaultValue={post.title} required maxLength={120} className={styles.textInput} />
            </div>
            <div className={styles.field}>
              <label htmlFor="slug">Address</label>
              <input id="slug" name="slug" defaultValue={post.slug} maxLength={100} className={styles.textInput} aria-describedby="slug-hint" />
              <span id="slug-hint" className={styles.hint}>
                /blog/<strong>{post.slug}</strong>. Leave empty to make one from the title. Changing it on a published article breaks old links.
              </span>
            </div>
            <div className={styles.field}>
              <label htmlFor="summary">Summary</label>
              <textarea id="summary" name="summary" defaultValue={post.summary} rows={2} maxLength={400} className={styles.textInput} aria-describedby="summary-hint" />
              <span id="summary-hint" className={styles.hint}>One or two sentences, shown under the title and in search results.</span>
            </div>
            <div className={styles.field}>
              <label htmlFor="body">Article</label>
              <textarea id="body" name="body" defaultValue={post.body} className={styles.bodyInput} aria-describedby="body-hint" />
              <span id="body-hint" className={styles.hint}>
                Markdown: <code>## Heading</code>, blank line between paragraphs, <code>- </code> for a list,{" "}
                <code>**bold**</code>, <code>*italic*</code>, <code>[text](/stock/KO)</code> for a link.
              </span>
            </div>
            <div className={styles.actionsRow}>
              <button type="submit" name="intent" value="save" className={styles.button}>Save</button>
              {live ? (
                <button type="submit" name="intent" value="unpublish" className={styles.button}>Unpublish</button>
              ) : (
                <button type="submit" name="intent" value="publish" className={styles.primary}>Save and publish</button>
              )}
            </div>
          </form>
          <form action={deletePost} className={styles.actionsRow} style={{ marginTop: 16 }}>
            <input type="hidden" name="id" value={post.id} />
            <span className={styles.spacer} />
            <DeleteButton className={styles.button} />
          </form>
        </section>

        <section className="open-section">
          <h2 className="section-title">Preview (last saved version)</h2>
          <div className={styles.preview} data-testid="article-preview">
            <Article post={post} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
