import type { Metadata } from "next";
import { PageLink } from "@/components/PageLink";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { publishedPosts } from "@/lib/blog";
import styles from "./blog.module.css";
import { postMeta } from "./PostDate";
import { canonical } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "The week in stocks",
  description:
    "Every week, a closer look at a few of the stocks of the day: how they did against the market and their competitors, and why.",
  alternates: canonical("/blog"),
};

export default async function BlogIndex() {
  const posts = await publishedPosts();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.wrap}>
          <h1 className="page-title">The week in stocks</h1>
          <p className="page-intro">
            Every week, a closer look at two or three of the stocks of the day: how they did
            against the market and their closest competitors over the last few months, and why.
          </p>
          {posts.length === 0 ? (
            <p className="open-section muted">No articles yet.</p>
          ) : (
            <ul className={styles.list} data-testid="blog-list">
              {posts.map((p) => (
                <li key={p.id} className={styles.item}>
                  <h2><PageLink href={`/blog/${p.slug}`}>{p.title}</PageLink></h2>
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
