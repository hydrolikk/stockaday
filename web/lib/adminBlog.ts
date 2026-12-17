import "server-only";
import { accountsSql } from "./accountsDb";
import { POST_COLUMNS, type Post, type PostRow, toPost } from "./blog";

// Articles as the admin sees them, drafts included, through web_app (SPEC §5.7).
export async function allPosts(): Promise<Post[]> {
  const rows = await accountsSql().unsafe<PostRow[]>(
    `SELECT ${POST_COLUMNS} FROM blog_posts
     ORDER BY (status = 'draft') DESC, coalesce(published_at, created_at) DESC LIMIT 200`);
  return rows.map(toPost);
}

export async function postById(id: number): Promise<Post | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await accountsSql().unsafe<PostRow[]>(
    `SELECT ${POST_COLUMNS} FROM blog_posts WHERE post_id = $1`, [id]);
  return rows.length ? toPost(rows[0]) : null;
}
