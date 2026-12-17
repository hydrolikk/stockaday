import { type NextRequest, NextResponse } from "next/server";
import { hit, searchLimit, tooManyResponse } from "@/lib/rateLimit";
import { MAX_QUERY, rankSearch } from "@/lib/search";
import { searchRows } from "@/lib/searchIndex";
import { getViewer } from "@/lib/viewer";

// GET /api/search?q=coca -> the top 8 matches (SPEC §5.2). Behind the password like every page,
// and for members only (SPEC §5.6), at most RATE_LIMIT_SEARCH requests a minute per IP.
export async function GET(request: NextRequest) {
  if (!(await getViewer()).premium) {
    return NextResponse.json({ error: "Search is for members." }, { status: 401 });
  }
  const verdict = await hit(searchLimit(), request.headers);
  if (!verdict.ok) return tooManyResponse(verdict);
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, MAX_QUERY);
  const results = q.trim() ? rankSearch(await searchRows(), q) : [];
  return NextResponse.json(
    { q, results },
    { headers: { "Cache-Control": "private, max-age=3600" } },
  );
}
