import { revalidatePath } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { safeEqual, verifyValue } from "@/lib/auth";
import { requestOrigin } from "@/lib/origin";
import { STREAM_COOKIE, fetchChannel, saveStream } from "@/lib/streams";
import { isPlatform, readPending } from "@/lib/streamRules";
import { getViewer } from "@/lib/viewer";

// Where Twitch or Kick sends the player back (SPEC §5.11). Checks the state against the signed
// cookie and the signed-in player, reads the channel (the token is revoked at once), saves it.
export async function GET(request: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const origin = await requestOrigin();
  const done = (result: string) => {
    const res = NextResponse.redirect(`${origin}/account?stream=${result}#streaming`, 303);
    res.cookies.set(STREAM_COOKIE, "", { path: "/api/stream", maxAge: 0 });
    return res;
  };
  if (!isPlatform(platform)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const q = request.nextUrl.searchParams;
  const raw = await verifyValue(request.cookies.get(STREAM_COOKIE)?.value, process.env.SESSION_SECRET ?? "");
  const pending = readPending(raw);
  const v = await getViewer();
  const state = q.get("state") ?? "";
  if (!pending || pending.platform !== platform || !safeEqual(pending.state, state)
    || !v.account || v.account.userId !== pending.userId) {
    return done("expired");
  }
  if (q.get("error")) return done("denied"); // the player said no on the platform's page
  const code = q.get("code");
  if (!code) return done("failed");
  const redirectUri = `${origin}/api/stream/${platform}/callback`;
  const channel = await fetchChannel(platform, code, redirectUri, pending.verifier, pending.fake).catch(() => null);
  if (!channel) return done("failed");
  if (!(await saveStream(pending.userId, platform, channel.id, channel.channel))) return done("taken");
  revalidatePath("/leaderboard");
  return done(`linked-${platform}`);
}
