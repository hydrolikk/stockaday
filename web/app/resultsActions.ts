"use server";

import { headers } from "next/headers";
import { hit, voteLimit } from "@/lib/rateLimit";
import { resultsSeen } from "@/lib/reveal";
import { getViewer } from "@/lib/viewer";

const TIMESTAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?[+-]\d\d(:\d\d)?$/;

/**
 * The results up to `through` have been shown to the signed-in player (SPEC §5.11), so they are
 * not shown again on any device. A server action is a public endpoint: it changes only the
 * caller's own row, and anything that is not a timestamp is ignored.
 */
export async function markResultsSeen(through: string): Promise<void> {
  if (typeof through !== "string" || !TIMESTAMP.test(through)) return;
  const v = await getViewer();
  if (!v.accounts || !v.user) return;
  if (!(await hit(voteLimit(), await headers())).ok) return;
  await resultsSeen(v.user.id, through);
}
