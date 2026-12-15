import { revalidatePath } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { bearerMatches } from "@/lib/auth";

// POST /api/revalidate: the nightly job (jobs/revalidate.py) asks for every cached page to be
// rebuilt from the fresh data (SPEC §5). Not behind the password: it needs
// `Authorization: Bearer <REVALIDATE_SECRET>` instead. Pages also refresh every hour anyway.
export async function POST(request: NextRequest) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.REVALIDATE_SECRET)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  revalidatePath("/", "layout"); // every page under the root layout
  return NextResponse.json({ revalidated: true, at: new Date().toISOString() });
}
