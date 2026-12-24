import { type NextRequest, NextResponse } from "next/server";
import { isSide } from "@/lib/pictureRules";
import { pictureFile } from "@/lib/streamPictures";
import { getRealViewer, getViewer } from "@/lib/viewer";

// GET /api/stream-picture/left?v=… -> the signed-in streamer's own picture (SPEC §5.11). An admin
// may add &user=<id> to see a user's. The address changes with the picture, so browsers keep it.
export async function GET(request: NextRequest, { params }: { params: Promise<{ side: string }> }) {
  const { side } = await params;
  const v = await getViewer();
  const asked = request.nextUrl.searchParams.get("user");
  const owner = asked && (await getRealViewer()).admin ? asked : v.account?.streamer && !asked ? v.account.userId : null;
  const file = owner && isSide(side) ? await pictureFile(owner, side) : null;
  if (!file) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
