import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth";
import { isDemo } from "@/lib/demo";

// Every page needs the shared password, except the login page itself (SPEC §5.1), and the
// revalidation endpoint, which checks its own secret instead (app/api/revalidate/route.ts).
// Vercel's own paths (/_vercel/insights for Web Analytics) skip it, so the login page is
// counted too. The public demo (DEMO_MODE=1, SPEC §5.5) has no password at all.
export async function proxy(request: NextRequest) {
  if (isDemo()) return NextResponse.next();
  if (request.nextUrl.pathname === "/api/revalidate") return NextResponse.next();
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
  matcher: ["/((?!login|_next/static|_next/image|_vercel|favicon.ico|robots.txt).*)"],
};
