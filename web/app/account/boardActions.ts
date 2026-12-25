"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkBoardName } from "@/lib/boardRules";
import { isOffensive } from "@/lib/nameFilter";
import {
  acceptInvite, cancelInvite, createBoard, declineInvite, deleteBoard, invitePlayer, joinByCode,
  leaveBoard, removeMember, renameBoard, resetJoinCode,
} from "@/lib/privateBoards";
import { TOO_MANY, boardLimit, hit } from "@/lib/rateLimit";
import { getViewer } from "@/lib/viewer";

// Private leaderboards (SPEC §5.11). Each action is a public endpoint: it re-reads the viewer,
// counts against the rate limit, and the library checks ownership and membership again.

export type BoardReply = { ok: boolean; message: string };
const idle: BoardReply = { ok: true, message: "" };

async function player(): Promise<{ id: string } | BoardReply> {
  const v = await getViewer();
  if (!v.accounts || !v.user) return { ok: false, message: "Log in first." };
  const verdict = await hit(boardLimit(), await headers());
  if (!verdict.ok) return { ok: false, message: TOO_MANY };
  return { id: v.user.id };
}

function done(message: string): BoardReply {
  revalidatePath("/account");
  revalidatePath("/leaderboard");
  return { ok: true, message };
}

const boardId = (form: FormData) => {
  const n = Number(form.get("board"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

function boardName(form: FormData) {
  const check = checkBoardName(String(form.get("name") ?? "").slice(0, 200));
  return check.ok && isOffensive(check.value)
    ? { ok: false as const, error: "That name has a word we don't allow. Pick another." } : check;
}

export async function createBoardAction(_prev: BoardReply, form: FormData): Promise<BoardReply> {
  const p = await player();
  if ("message" in p) return p;
  const check = boardName(form);
  if (!check.ok) return { ok: false, message: check.error };
  const r = await createBoard(p.id, check.value);
  return r.ok ? done("Created. Invite players or share the join link.") : { ok: false, message: r.error };
}

export async function renameBoardAction(_prev: BoardReply, form: FormData): Promise<BoardReply> {
  const p = await player();
  if ("message" in p) return p;
  const check = boardName(form);
  if (!check.ok) return { ok: false, message: check.error };
  const r = await renameBoard(p.id, check.value);
  return r.ok ? done("Saved.") : { ok: false, message: r.error };
}

export async function inviteAction(_prev: BoardReply, form: FormData): Promise<BoardReply> {
  const p = await player();
  if ("message" in p) return p;
  const name = String(form.get("player") ?? "").trim().slice(0, 40);
  if (!name) return { ok: false, message: "Type a player's leaderboard name." };
  const r = await invitePlayer(p.id, name);
  return r.ok ? done(`Invited ${name}.`) : { ok: false, message: r.error };
}

// Buttons without a message: they act, then the page shows the new state.
async function act(fn: (userId: string) => Promise<unknown>): Promise<void> {
  const p = await player();
  if ("message" in p) return;
  await fn(p.id);
  done("");
}

export async function resetLinkAction(): Promise<void> {
  await act((u) => resetJoinCode(u));
}

export async function deleteBoardAction(): Promise<void> {
  await act((u) => deleteBoard(u));
}

export async function cancelInviteAction(form: FormData): Promise<void> {
  const user = String(form.get("user") ?? "");
  await act((u) => cancelInvite(u, user));
}

export async function removeMemberAction(form: FormData): Promise<void> {
  const user = String(form.get("user") ?? "");
  await act((u) => removeMember(u, user));
}

export async function declineInviteAction(form: FormData): Promise<void> {
  const id = boardId(form);
  if (id) await act((u) => declineInvite(u, id));
}

export async function leaveBoardAction(form: FormData): Promise<void> {
  const id = boardId(form);
  if (id) await act((u) => leaveBoard(u, id));
}

export async function acceptInviteAction(_prev: BoardReply, form: FormData): Promise<BoardReply> {
  const p = await player();
  if ("message" in p) return p;
  const id = boardId(form);
  if (!id) return idle;
  const r = await acceptInvite(p.id, id);
  return r.ok ? done("Joined.") : { ok: false, message: r.error };
}

/** The join page's button: joins, then opens the board on the leaderboard. */
export async function joinAction(_prev: BoardReply, form: FormData): Promise<BoardReply> {
  const p = await player();
  if ("message" in p) return p;
  const r = await joinByCode(p.id, String(form.get("code") ?? ""));
  if (!r.ok) return { ok: false, message: r.error };
  done("");
  redirect(`/leaderboard?b=${r.boardId}`);
}
