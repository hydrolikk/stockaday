"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { nameSetByAdmin } from "@/lib/nameReports";
import { checkNickname } from "@/lib/nickname";
import {
  clearAdjustment, deleteUser, protectedAccount, setCustomTitle, setLevel, signOutEverywhere, suspend,
  unsuspend, userDetail,
} from "@/lib/userAdmin";
import { checkReason, checkTitle } from "@/lib/userAdminRules";
import { isSide } from "@/lib/pictureRules";
import { removePicture } from "@/lib/streamPictures";
import { setStreamer } from "@/lib/streams";
import { setNickname } from "@/lib/votes";
import { getRealViewer } from "@/lib/viewer";

// The admin's changes to one user (SPEC §5.6). Every action checks the admin again: a server
// action is a public endpoint, whatever page rendered its form.

export type AdminReply = { ok: boolean; message: string };

async function target(form: FormData) {
  const v = await getRealViewer();
  if (!v.admin || !v.user) throw new Error("Not allowed.");
  const d = await userDetail(String(form.get("userId") ?? ""));
  if (!d) return { error: { ok: false, message: "No such user." } as AdminReply };
  return { d, self: d.account.userId === v.user.id };
}

function done(userId: string, message: string): AdminReply {
  revalidatePath(`/admin/users/${encodeURIComponent(userId)}`);
  revalidatePath("/admin");
  revalidatePath("/leaderboard");
  return { ok: true, message };
}

const fail = (message: string): AdminReply => ({ ok: false, message });

/** The change was made here but Neon Auth refused its part: show the page as it is now. */
const partly = (userId: string, message: string): AdminReply => ({ ...done(userId, ""), ok: false, message });

export async function renameAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  const raw = String(form.get("nickname") ?? "").slice(0, 100).trim();
  let nickname: string | null = null;
  if (raw) {
    const c = checkNickname(raw);
    if (!c.ok) return fail(c.error);
    nickname = c.value;
  }
  if (!(await setNickname(t.d.account.userId, nickname))) return fail("Another player has that name.");
  await nameSetByAdmin(t.d.account.userId, t.d.nickname, nickname);
  return done(t.d.account.userId, nickname ? `Name set to ${nickname}.` : "Name cleared.");
}

export async function titleAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  const c = checkTitle(String(form.get("title") ?? "").slice(0, 200));
  if (!c.ok) return fail(c.error);
  await setCustomTitle(t.d.account.userId, c.value);
  return done(t.d.account.userId, c.value ? `Title set to ${c.value}.` : "Custom title removed.");
}

export async function levelAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  if (form.get("clear") === "1") {
    await clearAdjustment(t.d.account.userId);
    return done(t.d.account.userId, "XP adjustment removed.");
  }
  const level = Number(form.get("level"));
  const err = await setLevel(t.d.account.userId, level);
  return err ? fail(err) : done(t.d.account.userId, `Set to level ${level}.`);
}

export async function streamerAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  const on = form.get("on") === "1";
  const err = await setStreamer(t.d.account.userId, on);
  return err ? fail(err) : done(t.d.account.userId, on ? "Switched to Streamer." : "The Streamer plan is off.");
}

export async function removePictureAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  const side = form.get("side");
  if (!isSide(side)) return fail("No such picture.");
  await removePicture(t.d.account.userId, side);
  return done(t.d.account.userId, `The ${side} picture is removed.`);
}

export async function suspendAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  const id = t.d.account.userId;
  if (form.get("lift") === "1") {
    const err = await unsuspend(id);
    return err ? partly(id, err) : done(id, "Suspension lifted.");
  }
  if (t.self || protectedAccount(t.d.account.email)) return fail("Admin accounts cannot be suspended.");
  const err = await suspend(id, checkReason(String(form.get("reason") ?? "")));
  return err ? partly(id, err) : done(id, "Suspended.");
}

export async function signOutAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  if (t.self) return fail("Use Log out on your own account page.");
  const err = await signOutEverywhere(t.d.account.userId);
  return err ? partly(t.d.account.userId, err) : done(t.d.account.userId, "Signed out everywhere.");
}

export async function deleteAction(_p: AdminReply, form: FormData): Promise<AdminReply> {
  const t = await target(form);
  if ("error" in t) return t.error!;
  if (t.self || protectedAccount(t.d.account.email)) return fail("Admin accounts cannot be deleted here.");
  const typed = String(form.get("confirm") ?? "").trim().toLowerCase();
  if (typed !== t.d.account.email.toLowerCase()) return fail("Type the account's email to confirm.");
  const err = await deleteUser(t.d);
  if (err) return fail(err);
  revalidatePath("/admin");
  revalidatePath("/leaderboard");
  redirect("/admin?deleted=1"); // no email in the address: addresses end up in logs
}
