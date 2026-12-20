import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Sponsor } from "@/components/Sponsor";
import { publishedPost } from "@/lib/blog";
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
      type: "article", title: post.title, description: post.summary || undefined,
      publishedTime: post.publishedAt ?? undefined, modifiedTime: post.updatedAt,
    },
  };
}

export default async function BlogPost({ params }: Props) {
  const post = await publishedPost((await params).slug);
  if (!post) notFound();
  const { premium } = await getViewer();
  // Structured data for search engines and AI assistants (schema.org Article).
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Article", headline: post.title,
    description: post.summary, datePublished: post.publishedAt, dateModified: post.updatedAt,
    author: { "@type": "Organization", name: "Stock A Day" },
  };
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.wrap}>
          <script
            type="application/ld+json"
            // JSON.stringify output with "<" escaped cannot close the script element.
            dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
          />
          <Article post={post} />
          <Sponsor card={premium ? null : sponsorFor("blog")} />
          <Link href="/blog" className={styles.back}>← All articles</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
