import { NextResponse } from "next/server";
import { FAKE_COOKIE, fakeAuth } from "@/lib/session";

// e2e only (AUTH_FAKE=1, never on Vercel).
export async function POST() {
  if (!fakeAuth()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(FAKE_COOKIE);
  return res;
}
