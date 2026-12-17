import "server-only";
import { sql } from "./db";

// Published articles, read like all public data through the read-only role (SPEC §5.7).
export interface Post {
  id: number;
  slug: string;
  title: string;
  summary: string;
  body: string;
  status: "draft" | "published";
  weekStart: string | null;
  weekEnd: string | null;
  tickers: string[];
  model: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export type PostRow = {
  post_id: number; slug: string; title: string; summary: string; body: string;
  status: "draft" | "published"; week_start: string | null; week_end: string | null;
  tickers: string[]; model: string | null; created_at: Date; updated_at: Date; published_at: Date | null;
};

export const POST_COLUMNS = "post_id, slug, title, summary, body, status, week_start::text,"
  + " week_end::text, tickers, model, created_at, updated_at, published_at";

export function toPost(r: PostRow): Post {
  return {
    id: r.post_id, slug: r.slug, title: r.title, summary: r.summary, body: r.body, status: r.status,
    weekStart: r.week_start, weekEnd: r.week_end, tickers: r.tickers, model: r.model,
    createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(),
    publishedAt: r.published_at?.toISOString() ?? null,
  };
}

export async function publishedPosts(limit = 50): Promise<Post[]> {
  const rows = await sql.unsafe<PostRow[]>(
    `SELECT ${POST_COLUMNS} FROM blog_posts WHERE status = 'published'
     ORDER BY published_at DESC LIMIT $1`, [limit]);
  return rows.map(toPost);
}

export async function publishedPost(slug: string): Promise<Post | null> {
  const rows = await sql.unsafe<PostRow[]>(
    `SELECT ${POST_COLUMNS} FROM blog_posts WHERE status = 'published' AND slug = $1`, [slug]);
  return rows.length ? toPost(rows[0]) : null;
}
