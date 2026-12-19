"use server";

import { headers } from "next/headers";
import { todayUtc } from "@/lib/picks";
import { type Horizon, isHorizon } from "@/lib/voteDates";
import { TOO_MANY, hit, voteLimit } from "@/lib/rateLimit";
import { getViewer } from "@/lib/viewer";
import { type Direction, type VoteState, castVote, voteState } from "@/lib/votes";

// The votes on today's pick, one per horizon (SPEC §5.11). A server action is a public endpoint: it re-checks who
// is asking, takes only today's UTC date, and never changes a vote already cast.

export type VoteReply = { ok: true; state: VoteState } | { ok: false; error: string };

export async function voteOnToday(horizon: Horizon, direction: Direction): Promise<VoteReply> {
  if (direction !== "up" && direction !== "down") return { ok: false, error: "Pick up or down." };
  if (!isHorizon(horizon)) return { ok: false, error: "Pick a vote." };
  const v = await getViewer();
  if (!v.accounts || !v.user) return { ok: false, error: "Log in to vote." };
  const verdict = await hit(voteLimit(), await headers());
  if (!verdict.ok) return { ok: false, error: TOO_MANY };
  const today = todayUtc();
  const before = await voteState(v.user.id, today);
  if (!before.open) return { ok: false, error: "Voting opens in a few minutes. Try again shortly." };
  if (!before.votes.find((x) => x.horizon === horizon)?.myVote) {
    await castVote(v.user.id, today, horizon, direction);
  }
  return { ok: true, state: await voteState(v.user.id, today) };
}
