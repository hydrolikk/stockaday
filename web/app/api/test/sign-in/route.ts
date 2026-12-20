import { type NextRequest, NextResponse } from "next/server";
import { signValue } from "@/lib/auth";
import { authLimit, hit, tooManyResponse } from "@/lib/rateLimit";
import { FAKE_COOKIE, fakeAuth, fakeCookieValue } from "@/lib/session";

// e2e only (AUTH_FAKE=1, never on Vercel): POST {email} signs in as that address, no password.
export async function POST(request: NextRequest) {
  if (!fakeAuth()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const verdict = await hit(authLimit(), request.headers); // like the real auth routes
  if (!verdict.ok) return tooManyResponse(verdict);
  const { email } = (await request.json()) as { email?: string };
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: "Enter an email address." }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(FAKE_COOKIE, await signValue(process.env.SESSION_SECRET ?? "", fakeCookieValue(email.toLowerCase(), false)), {
    httpOnly: true, sameSite: "lax", path: "/",
  });
  return res;
}
