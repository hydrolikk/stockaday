import { type NextRequest, NextResponse } from "next/server";
import { MAX_QUERY, rankSearch } from "@/lib/search";
import { searchRows } from "@/lib/searchIndex";

// GET /api/search?q=coca -> the top 8 matches (SPEC §5.2). Behind the password like every page.
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, MAX_QUERY);
  const results = q.trim() ? rankSearch(await searchRows(), q) : [];
  return NextResponse.json(
    { q, results },
    { headers: { "Cache-Control": "private, max-age=3600" } },
  );
}
