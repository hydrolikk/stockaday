import { publishedPosts } from "@/lib/blog";
import { indexable, isDemo } from "@/lib/demo";
import { llmsText } from "@/lib/seo";

export const dynamic = "force-dynamic";

// A guide for AI assistants (SPEC §5.8), on the public site only.
export async function GET() {
  if (!indexable() || isDemo()) return new Response("Not found", { status: 404 });
  return new Response(llmsText(await publishedPosts(50)), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
