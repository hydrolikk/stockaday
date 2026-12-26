"use server";

import { headers } from "next/headers";
import { todayUtc } from "@/lib/picks";
import { type Horizon, isHorizon } from "@/lib/voteDates";
import { TOO_MANY, hit, voteLimit } from "@/lib/rateLimit";
import { emailVerifiedNow } from "@/lib/session";
import { getViewer } from "@/lib/viewer";
import { type Direction, type VoteState, castVote, voteState } from "@/lib/votes";

// The votes on today's pick, one per horizon (SPEC §5.11). A server action is a public endpoint: it re-checks who
// is asking and that their email is confirmed (one person, one player), takes only today's UTC date, and
// never changes a vote already cast. The page says which pick it shows: a page left open past midnight
// UTC gets "closed", not a vote on the new pick it has not shown.

export type VoteReply = { ok: true; state: VoteState } | { ok: false; error: string };

const VOTING_CLOSED = "Voting on this pick has closed. Reload the page for today's stock.";

export async function voteOnToday(pickDate: string, horizon: Horizon, direction: Direction): Promise<VoteReply> {
  if (direction !== "up" && direction !== "down") return { ok: false, error: "Pick up or down." };
  if (!isHorizon(horizon)) return { ok: false, error: "Pick a vote." };
  const v = await getViewer();
  if (!v.accounts || !v.user) return { ok: false, error: "Log in to vote." };
  const verdict = await hit(voteLimit(), await headers());
  if (!verdict.ok) return { ok: false, error: TOO_MANY };
  if (!(await emailVerifiedNow(v.user))) return { ok: false, error: "Confirm your email address first, on your account page." };
  const today = todayUtc();
  if (pickDate !== today) return { ok: false, error: VOTING_CLOSED };
  const before = await voteState(v.user.id, today);
  if (!before.open) return { ok: false, error: "Voting opens in a few minutes. Try again shortly." };
  if (!before.votes.find((x) => x.horizon === horizon)?.myVote) {
    await castVote(v.user.id, today, horizon, direction);
  }
  return { ok: true, state: await voteState(v.user.id, today) };
}
