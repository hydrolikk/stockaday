import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Sponsor } from "@/components/Sponsor";
import { publishedPost } from "@/lib/blog";
import { OPEN_GRAPH, articleJsonLd } from "@/lib/seo";
import { sponsorFor } from "@/lib/sponsors";
import { getViewer } from "@/lib/viewer";
import { Article } from "../Article";
import styles from "../blog.module.css";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await publishedPost((await params).slug);
  if (!post) return { title: "Article not found" };
  return {
    title: post.title,
    description: post.summary || undefined,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      ...OPEN_GRAPH, type: "article", title: post.title, description: post.summary || undefined,
      publishedTime: post.publishedAt ?? undefined, modifiedTime: post.updatedAt,
    },
  };
}

export default async function BlogPost({ params }: Props) {
  const post = await publishedPost((await params).slug);
  if (!post) notFound();
  const { premium } = await getViewer();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.wrap}>
          <JsonLd data={articleJsonLd(post)} />
          <Article post={post} />
          <Sponsor card={premium ? null : sponsorFor("blog")} />
          <Link href="/blog" className={styles.back}>← All articles</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
