"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { isKind } from "@/lib/notificationRules";
import { noticesSeen, setSwitch } from "@/lib/notifications";
import { TOO_MANY, hit, noticeLimit } from "@/lib/rateLimit";
import { getViewer } from "@/lib/viewer";

// A player's notifications (SPEC §5.11). Server actions are public endpoints: each changes only the
// caller's own row, and ignores anything the page would not have sent.

/** The list has been on screen up to `through`, in milliseconds: no longer new, on any device. */
export async function markNoticesSeen(through: number): Promise<void> {
  if (!Number.isSafeInteger(through) || through <= 0) return;
  const v = await getViewer();
  if (!v.account?.notifications || !(await hit(noticeLimit(), await headers())).ok) return;
  await noticesSeen(v.account.userId, through);
}

/** Turns a kind of notification on or off; answers what went wrong, or null. */
export async function switchNotices(kind: string, on: boolean): Promise<string | null> {
  const v = await getViewer();
  if (!v.account?.notifications) return "Log in first.";
  if (!isKind(kind) || typeof on !== "boolean") return "No such notification.";
  if (!(await hit(noticeLimit(), await headers())).ok) return TOO_MANY;
  await setSwitch(v.account.userId, kind, on);
  revalidatePath("/notifications");
  return null;
}
