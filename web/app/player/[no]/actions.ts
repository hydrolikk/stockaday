"use server";

import { headers } from "next/headers";
import { isReason, reportName } from "@/lib/nameReports";
import { TOO_MANY, hit, reportLimit } from "@/lib/rateLimit";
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
