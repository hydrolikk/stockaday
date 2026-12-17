import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { publishedPosts } from "@/lib/blog";
import styles from "./blog.module.css";
import { postMeta } from "./PostDate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "The week in stocks",
  description: "A weekly look back at the stocks of the day, the market, sectors and the biggest movers.",
};

export default async function BlogIndex() {
  const posts = await publishedPosts();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.wrap}>
          <h1 className={styles.heading}>The week in stocks</h1>
          <p className={styles.intro}>
            Every week: the stocks of the day and how they did, the market and sectors, and the
            biggest movers, from this site’s own data.
          </p>
          {posts.length === 0 ? (
            <p className="card section muted" style={{ margin: 0 }}>No articles yet.</p>
          ) : (
            <ul className={styles.list} data-testid="blog-list">
              {posts.map((p) => (
                <li key={p.id} className={`card ${styles.item}`}>
                  <h2><Link href={`/blog/${p.slug}`}>{p.title}</Link></h2>
                  <p className={styles.meta}>{postMeta(p.publishedAt, p.body)}</p>
                  {p.summary && <p className={styles.summary}>{p.summary}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
