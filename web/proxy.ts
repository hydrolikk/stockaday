import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth";

// Every page needs the shared password, except the login page itself (SPEC §5.1).
export async function proxy(request: NextRequest) {
  const ok = await verifyToken(
    request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET ?? "",
  );
  if (ok) return NextResponse.next();
  const login = new URL("/login", request.url);
  const { pathname, search } = request.nextUrl;
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
