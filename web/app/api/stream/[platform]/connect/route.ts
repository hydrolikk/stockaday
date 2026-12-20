import { type NextRequest, NextResponse } from "next/server";
import { signValue } from "@/lib/auth";
import { requestOrigin } from "@/lib/origin";
import { hit, tooManyResponse, voteLimit } from "@/lib/rateLimit";
import { fakeAuth } from "@/lib/session";
import { STREAM_COOKIE, streamClient } from "@/lib/streams";
import {
  PENDING_MINUTES, type Pending, authorizeUrl, isPlatform, pkceChallenge, randomToken, validChannel,
} from "@/lib/streamRules";
import { getViewer } from "@/lib/viewer";

// Starts linking a Twitch or Kick channel (SPEC §5.11): sends the signed-in player to the
// platform's sign-in, with a state (and for Kick a PKCE verifier) kept in a signed cookie.
export async function GET(request: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const origin = await requestOrigin();
  const back = (why: string) => NextResponse.redirect(`${origin}/account?stream=${why}#streaming`, 303);
  if (!isPlatform(platform)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const v = await getViewer();
  if (!v.accounts) return NextResponse.redirect(`${origin}/`, 303);
  if (!v.user || !v.account) return NextResponse.redirect(`${origin}/auth/sign-in?next=/account`, 303);
  const verdict = await hit(voteLimit(), request.headers);
  if (!verdict.ok) return tooManyResponse(verdict);
  const client = streamClient(platform);
  if (!client) return back("off");

  const fake = request.nextUrl.searchParams.get("channel");
  const pending: Pending = {
    platform, state: randomToken(), verifier: randomToken(), userId: v.account.userId,
    expires: Date.now() + PENDING_MINUTES * 60_000,
    // e2e: the channel to pretend the player signed in with, by default one made from their id.
    ...(fakeAuth() ? { fake: validChannel(fake) ? fake : v.account.userId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40) } : {}),
  };
  const redirectUri = `${origin}/api/stream/${platform}/callback`;
  const target = fakeAuth()
    ? `${redirectUri}?code=fake&state=${pending.state}`
    : authorizeUrl(platform, client.id, redirectUri, pending.state, await pkceChallenge(pending.verifier));
  const res = NextResponse.redirect(target, 303);
  res.cookies.set(STREAM_COOKIE, await signValue(process.env.SESSION_SECRET ?? "", JSON.stringify(pending)), {
    httpOnly: true, sameSite: "lax", secure: origin.startsWith("https:"), path: "/api/stream",
    maxAge: PENDING_MINUTES * 60,
  });
  return res;
}
