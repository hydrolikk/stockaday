import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath, signValue } from "@/lib/auth";
import { requestOrigin } from "@/lib/origin";
import { FAKE_COOKIE, fakeAuth, fakeCookieValue } from "@/lib/session";

// e2e only (AUTH_FAKE=1, never on Vercel): stands in for Google's page and Neon Auth's callback.
// The test's own cookie `sad_fake_google` says how it goes: an email signs in as that address,
// "error:<code>" comes back with that error. `callback` and `error` are paths on this site.
export async function GET(request: NextRequest) {
  if (!fakeAuth()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const origin = await requestOrigin();
  const outcome = decodeURIComponent(request.cookies.get("sad_fake_google")?.value ?? "");
  const q = request.nextUrl.searchParams;
  if (outcome.startsWith("error:")) {
    const back = new URL(safeNextPath(q.get("error")), origin);
    back.searchParams.set("error", outcome.slice("error:".length));
    return NextResponse.redirect(back, 303);
  }
  if (!outcome.includes("@")) return NextResponse.json({ error: "Set sad_fake_google first." }, { status: 400 });
  const res = NextResponse.redirect(`${origin}${safeNextPath(q.get("callback"))}`, 303);
  res.cookies.set(FAKE_COOKIE, await signValue(process.env.SESSION_SECRET ?? "", fakeCookieValue(outcome.toLowerCase(), true)), {
    httpOnly: true, sameSite: "lax", path: "/",
  });
  return res;
}
