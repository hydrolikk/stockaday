import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { allPosts } from "@/lib/adminBlog";
import { formatDate } from "@/lib/format";
import { getRealViewer } from "@/lib/viewer";
import styles from "../admin.module.css";
import { createPost } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Articles · Admin", robots: { index: false } };

const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : "—");

export default async function ArticlesAdmin({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  if (!(await getRealViewer()).admin) notFound();
  const posts = await allPosts();
  const { deleted } = await searchParams;
  return (
    <>
      <SiteHeader />
      <main className="container">
        <p className={styles.crumbs}><Link href="/admin">Admin</Link> / Articles</p>
        <div className={styles.titleRow}>
          <h1 className="page-title">Articles</h1>
          <form action={createPost}><button type="submit" className={styles.primary}>New article</button></form>
        </div>
        <p className={`muted ${styles.sub}`}>
          A draft is written every Sunday from the week’s data. Read it, edit it, then publish it.
        </p>
        {deleted && <p className={styles.flash} role="status" data-testid="flash">Article deleted.</p>}
        <section className="open-section">
          <div className={styles.scroll}>
            <table className={styles.table} data-testid="articles">
              <thead>
                <tr><th scope="col">Title</th><th scope="col">Status</th><th scope="col">Week</th><th scope="col">Published</th><th scope="col">Edited</th></tr>
              </thead>
              <tbody>
                {posts.length === 0 && <tr><td colSpan={5} className="muted">No articles yet.</td></tr>}
                {posts.map((p) => (
                  <tr key={p.id} data-slug={p.slug}>
                    <td className={styles.email}><Link href={`/admin/articles/${p.id}`}>{p.title}</Link></td>
                    <td><span className={p.status === "draft" ? styles.badgeStrong : styles.badge}>{p.status === "draft" ? "Draft" : "Published"}</span></td>
                    <td>{p.weekEnd ? `to ${day(p.weekEnd)}` : "—"}</td>
                    <td>{day(p.publishedAt)}</td>
                    <td>{day(p.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
