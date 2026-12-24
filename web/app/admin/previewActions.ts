"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PREVIEW_COOKIE, previewKind } from "@/lib/preview";
import { getRealViewer } from "@/lib/viewer";

/**
 * Shows the admin the site as someone else sees it, or as themselves again when `as` is empty
 * (SPEC §5.6). From /admin it opens the homepage; from the bar, the page they are on is redrawn.
 */
export async function viewAs(form: FormData): Promise<void> {
  if (!(await getRealViewer()).admin) throw new Error("Not allowed.");
  const kind = previewKind(form.get("as"));
  const jar = await cookies();
  if (kind) {
    jar.set(PREVIEW_COOKIE, kind, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/",
    });
  } else {
    jar.delete(PREVIEW_COOKIE);
  }
  if (form.get("go") === "home") redirect("/");
}
