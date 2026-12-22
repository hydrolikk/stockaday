import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/lib/auth";
import { GOOGLE_RETURN, VERIFIER_PARAM } from "@/lib/google";
import { neonAuth } from "@/lib/neonAuth";
import { requestOrigin } from "@/lib/origin";
import { fakeAuth, getSessionUser, googleSignIn } from "@/lib/session";

// Where Google's sign-in comes back to (SPEC §5.6), in two steps. Neon Auth sends the browser
// here with a one-time code; its library's middleware swaps the code for the session cookies
// (checked against a cookie set before leaving, so the code is useless in another browser) and
// sends the browser back here without it. Then the visitor goes on to the page they wanted.
export async function GET(request: NextRequest) {
  const origin = await requestOrigin();
  const q = request.nextUrl.searchParams;
  const next = safeNextPath(q.get("next") ?? "/account");
  const go = (path: string) => NextResponse.redirect(`${origin}${path}`, 303);
  const failed = (code: string) =>
    go(`/auth/sign-in?error=${encodeURIComponent(code)}&next=${encodeURIComponent(next)}`);
  if (!googleSignIn()) return go("/auth/sign-in");

  if (q.has(VERIFIER_PARAM)) {
    if (fakeAuth()) return failed("failed");
    // The library answers with a redirect to this same page. Anything else (its own login page,
    // or "carry on") means the code could not be checked.
    const res = await neonAuth().middleware()(request);
    const to = res.headers.get("location");
    return to && new URL(to, origin).pathname === GOOGLE_RETURN ? res : failed("failed");
  }
  const error = q.get("error");
  if (error) return failed(error);
  return (await getSessionUser()) ? go(next) : failed("failed");
}
