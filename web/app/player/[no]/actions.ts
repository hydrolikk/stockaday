"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { blockPlayer, unblockPlayer } from "@/lib/blocks";
import { isReason, reportName } from "@/lib/nameReports";
import { TOO_MANY, blockLimit, hit, reportLimit } from "@/lib/rateLimit";
import { getViewer } from "@/lib/viewer";

export type ReportReply = { ok: boolean; message: string };

/** Reports the name a player chose (SPEC §5.11). A public endpoint: it reads the viewer again. */
export async function reportNameAction(_prev: ReportReply, form: FormData): Promise<ReportReply> {
  const fail = (message: string): ReportReply => ({ ok: false, message });
  const v = await getViewer();
  if (!v.accounts || !v.user) return fail("Log in first.");
  const no = Number(form.get("player"));
  const reason = form.get("reason");
  if (!Number.isSafeInteger(no) || !isReason(reason)) return fail("Say what is wrong with the name.");
  const verdict = await hit(reportLimit(), await headers());
  if (!verdict.ok) return fail(TOO_MANY);
  if (!(await reportName(v.user.id, no, String(form.get("name") ?? "").slice(0, 100), reason))) {
    return fail("This player has another name now. Reload the page.");
  }
  return { ok: true, message: "Thanks. We will look at this name." };
}

/** Everything the block list changes. */
function refresh() {
  for (const path of ["/account", "/leaderboard", "/notifications"]) revalidatePath(path);
}

/** Blocks a player (SPEC §5.11), from their profile or an invitation. Empty message: done. */
export async function blockPlayerAction(_prev: { message: string }, form: FormData): Promise<{ message: string }> {
  const v = await getViewer();
  if (!v.accounts || !v.user) return { message: "Log in first." };
  const no = Number(form.get("player"));
  if (!(await hit(blockLimit(), await headers())).ok) return { message: TOO_MANY };
  if (!Number.isSafeInteger(no) || !(await blockPlayer(v.user.id, no))) {
    return { message: "This player can't be blocked. Reload the page." };
  }
  refresh();
  return { message: "" };
}

export async function unblockPlayerAction(form: FormData): Promise<void> {
  const v = await getViewer();
  const no = Number(form.get("player"));
  if (!v.accounts || !v.user || !Number.isSafeInteger(no)) return;
  if (!(await hit(blockLimit(), await headers())).ok) return;
  await unblockPlayer(v.user.id, no);
  refresh();
}
