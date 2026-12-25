"use server";

import { revalidatePath } from "next/cache";
import { accountsSql } from "@/lib/accountsDb";
import { decideName } from "@/lib/nameReports";
import { setStreamer } from "@/lib/streams";
import { getRealViewer } from "@/lib/viewer";

// Admin changes (SPEC §5.6). Every action checks the admin again: a server action is a public
// endpoint, whatever page rendered its form.
async function requireAdmin(): Promise<string> {
  const v = await getRealViewer();
  if (!v.admin || !v.user) throw new Error("Not allowed.");
  return v.user.email;
}

const done = () => revalidatePath("/admin", "layout"); // the list and each user's page

export async function setSignupsOpen(form: FormData): Promise<void> {
  await requireAdmin();
  const open = form.get("open") === "true";
  await accountsSql()`
    INSERT INTO app_settings (key, value, updated_at) VALUES ('signups_open', ${JSON.stringify(open)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  done();
}

export async function addInvite(form: FormData): Promise<void> {
  const by = await requireAdmin();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;
  const sql = accountsSql();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO invites (email, invited_by) VALUES (${email}, ${by}) ON CONFLICT DO NOTHING`;
    // Someone who signed up before being invited is approved now.
    await tx`UPDATE app_users SET approved = true, updated_at = now() WHERE lower(email) = ${email}`;
  });
  done();
}

export async function removeInvite(form: FormData): Promise<void> {
  await requireAdmin();
  await accountsSql()`DELETE FROM invites WHERE email = ${String(form.get("email") ?? "")}`;
  done();
}

export async function setApproved(form: FormData): Promise<void> {
  await requireAdmin();
  await accountsSql()`
    UPDATE app_users SET approved = ${form.get("value") === "true"}, updated_at = now()
    WHERE user_id = ${String(form.get("userId") ?? "")}`;
  done();
}

export async function setPremiumOverride(form: FormData): Promise<void> {
  await requireAdmin();
  await accountsSql()`
    UPDATE app_users SET premium_override = ${form.get("value") === "true"}, updated_at = now()
    WHERE user_id = ${String(form.get("userId") ?? "")}`;
  done();
}

/** The list's switch; the user's own page has one that also shows errors (users/actions.ts). */
export async function toggleStreamer(form: FormData): Promise<void> {
  await requireAdmin();
  await setStreamer(String(form.get("userId") ?? ""), form.get("value") === "true");
  done();
}

/** A reported name (SPEC §5.11): removed, or kept as it is. */
export async function decideReportedName(form: FormData): Promise<void> {
  await requireAdmin();
  const outcome = form.get("outcome") === "removed" ? "removed" : "kept";
  await decideName(String(form.get("userId") ?? ""), String(form.get("name") ?? ""), outcome);
  revalidatePath("/leaderboard");
  done();
}
