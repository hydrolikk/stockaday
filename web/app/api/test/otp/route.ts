import { type NextRequest, NextResponse } from "next/server";
import { signValue } from "@/lib/auth";
import { authLimit, hit, tooManyResponse } from "@/lib/rateLimit";
import { FAKE_CODE, FAKE_COOKIE, fakeAuth, fakeCookieValue, getSessionUser } from "@/lib/session";

// e2e only (AUTH_FAKE=1, never on Vercel): stands in for Neon Auth's email codes. No email is
// sent; the code is always FAKE_CODE.
//   {action: "send"}                      → ok
//   {action: "verify", otp}               → marks the signed-in fake user verified
//   {action: "reset", email, otp, password} → ok when the code is right
export async function POST(request: NextRequest) {
  if (!fakeAuth()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const verdict = await hit(authLimit(), request.headers); // like the real auth routes
  if (!verdict.ok) return tooManyResponse(verdict);
  const body = (await request.json()) as { action?: string; otp?: string; password?: string };
  if (body.action === "send") return NextResponse.json({ ok: true });
  if (body.otp !== FAKE_CODE) {
    return NextResponse.json({ error: "That code is not right. Check the email and try again." }, { status: 400 });
  }
  if (body.action === "reset") {
    if ((body.password ?? "").length < 8) {
      return NextResponse.json({ error: "Use at least 8 characters for the password." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  }
  if (body.action === "verify") {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const res = NextResponse.json({ ok: true });
    res.cookies.set(FAKE_COOKIE, await signValue(process.env.SESSION_SECRET ?? "", fakeCookieValue(user.email, true)), {
      httpOnly: true, sameSite: "lax", path: "/",
    });
    return res;
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
