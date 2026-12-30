"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_DAYS, createToken, safeEqual, safeNextPath } from "@/lib/auth";
import { hit, sitePasswordLimit } from "@/lib/rateLimit";

export async function login(_prev: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const expected = process.env.SITE_PASSWORD ?? "";
  const secret = process.env.SESSION_SECRET ?? "";
  if (!expected || !secret) return { error: "The site password is not configured." };
  // Counted before the password is read, so the right one is refused too once the tries are used up.
  const tries = await hit(sitePasswordLimit(), await headers());
  if (!tries.ok) {
    const minutes = Math.ceil(tries.retryAfter / 60);
    return { error: `Too many tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` };
  }
  const given = String(form.get("password") ?? "");
  if (!safeEqual(given, expected)) {
    await new Promise((r) => setTimeout(r, 400)); // slow down guessing
    return { error: "Wrong password." };
  }
  (await cookies()).set(SESSION_COOKIE, await createToken(secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  redirect(safeNextPath(String(form.get("next") ?? "")));
}
