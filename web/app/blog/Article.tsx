import { type Post } from "@/lib/blog";
import { Markdown } from "@/lib/markdown";
import styles from "./blog.module.css";
import { postMeta } from "./PostDate";

/** One article, as readers see it (and as the admin preview shows it). */
export function Article({ post }: { post: Pick<Post, "title" | "summary" | "body" | "publishedAt" | "status" | "model"> }) {
  return (
    <article className={`card ${styles.article}`} data-testid="article">
      {post.status === "draft" && <span className={styles.draft}>Draft</span>}
      <h1 className={styles.title}>{post.title}</h1>
      <p className={styles.meta}>{postMeta(post.publishedAt, post.body)}</p>
      {post.summary && <p className={styles.lede}>{post.summary}</p>}
      <Markdown source={post.body} className={styles.body} />
      <p className={styles.note}>
        {post.model ? "Drafted with AI from this site’s data and web research, then reviewed and edited before publishing. " : ""}
        For information only, not investment advice. Prices are split-adjusted closes; headlines
        are quoted as titles from their sources.
      </p>
    </article>
  );
}
