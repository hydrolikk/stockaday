import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth";
import { isDemo } from "@/lib/demo";
import { counterPaths } from "@/lib/visitCounter";

// Every page needs the shared password, except the login page itself (SPEC §5.1), and the
// revalidation endpoint, which checks its own secret instead (app/api/revalidate/route.ts).
// The visit counter's addresses skip it (Vercel Web Analytics: this project's own, or the older
// /_vercel/insights), so people without the password are counted too. The public demo
// (DEMO_MODE=1, SPEC §5.5) has no password at all, and neither has the site once it opens to
// the public (PUBLIC_SITE=1, SPEC §5.6).
// Accounts' own endpoints skip it too: Neon Auth's, Stripe's webhook (which checks its signature)
// and the e2e-only test sign-in (which answers 404 unless AUTH_FAKE=1 off Vercel).
const OPEN_PREFIXES = ["/api/revalidate", "/api/auth/", "/api/stripe/webhook", "/api/test/"];
// Pages open to everyone while the rest is gated: the Lifestyle page and its categories' pages
// (SPEC §5.10), because affiliate programs review them before they accept the site, and the legal
// pages (SPEC §5.8) and the one on deleting an account (SPEC §5.6), which app stores ask to open
// without signing in.
const OPEN_PAGES = /^\/(delete-account|disclaimer|privacy|terms|lifestyle(\/[a-z0-9-]+)?)$/;
// Next.js writes the setting's value in here when it builds the site.
const COUNTER_PATHS = counterPaths(process.env.NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG);

export async function proxy(request: NextRequest) {
  if (isDemo() || process.env.PUBLIC_SITE === "1") return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (OPEN_PREFIXES.some((p) => path === p || path.startsWith(p))) return NextResponse.next();
  if (OPEN_PAGES.test(path) || COUNTER_PATHS.has(path)) return NextResponse.next();
  const ok = await verifyToken(
    request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET ?? "",
  );
  if (ok) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  const { pathname, search } = request.nextUrl;
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|_vercel|favicon.ico|icon.svg|apple-icon.png|og.png|robots.txt).*)"],
};
