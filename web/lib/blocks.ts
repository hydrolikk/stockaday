import "server-only";
import type postgres from "postgres";
import { cache } from "react";
import { accountsSql } from "./accountsDb";
import { displayName } from "./nickname";

// Blocking a player (SPEC §5.11). Everything is decided when a page is read, from this one list:
// nothing tells the blocked player, and unblocking brings back all but their place in the
// blocker's private leaderboard.

/** The table is missing until the nightly update after the merge has run migration 0038. */
const missing = (err: unknown) => (err as { code?: string }).code === "42P01";

/** What stands in for a blocked player's name where something of theirs must still show. */
export const BLOCKED_NAME = "a player you blocked";

/** The user ids this player blocked; null before migration 0038. */
export const blockedBy = cache(async (userId: string | null): Promise<Set<string> | null> => {
  try {
    const rows = await accountsSql()<{ blocked_id: string }[]>`
      SELECT blocked_id FROM player_blocks WHERE user_id = ${userId}`;
    return new Set(rows.map((r) => r.blocked_id));
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
});

/** Whether userId blocked otherId, inside a transaction (which a missing table must not end). */
export async function hasBlocked(tx: postgres.TransactionSql, userId: string, otherId: string): Promise<boolean> {
  try {
    const rows = await tx.savepoint((sp) => sp`
      SELECT 1 FROM player_blocks WHERE user_id = ${userId} AND blocked_id = ${otherId}`);
    return rows.length > 0;
  } catch (err) {
    if (missing(err)) return false;
    throw err;
  }
}

export interface BlockedPlayer { playerNo: number; name: string }

/** The players this player blocked, the latest first. */
export async function blockedPlayers(userId: string): Promise<BlockedPlayer[]> {
  try {
    const rows = await accountsSql()<{ player_no: string; nickname: string | null }[]>`
      SELECT u.player_no::text, u.nickname FROM player_blocks b JOIN app_users u ON u.user_id = b.blocked_id
      WHERE b.user_id = ${userId} ORDER BY b.created_at DESC, u.player_no`;
    return rows.map((r) => ({ playerNo: Number(r.player_no), name: displayName(r.nickname, r.player_no) }));
  } catch (err) {
    if (missing(err)) return [];
    throw err;
  }
}

/**
 * Blocks a player, and takes them out of the blocker's own private leaderboard. False when there
 * is no such player to block: robots cannot invite or join anything, so they stay.
 */
export async function blockPlayer(userId: string, playerNo: number): Promise<boolean> {
  return accountsSql().begin(async (tx) => {
    const [p] = await tx<{ user_id: string }[]>`
      SELECT user_id FROM app_users WHERE player_no = ${playerNo} AND user_id <> ${userId} AND NOT is_bot`;
    if (!p) return false;
    // Locked as a join locks it, so that nobody slips in while being blocked.
    const [own] = await tx<{ board_id: string }[]>`
      SELECT board_id::text FROM private_boards WHERE owner_id = ${userId} FOR UPDATE`;
    await tx`INSERT INTO player_blocks (user_id, blocked_id) VALUES (${userId}, ${p.user_id}) ON CONFLICT DO NOTHING`;
    if (own) {
      await tx`DELETE FROM private_board_members WHERE board_id = ${own.board_id} AND user_id = ${p.user_id}`;
      await tx`DELETE FROM private_board_invites WHERE board_id = ${own.board_id} AND user_id = ${p.user_id}`;
    }
    return true;
  });
}

export async function unblockPlayer(userId: string, playerNo: number): Promise<void> {
  await accountsSql()`
    DELETE FROM player_blocks WHERE user_id = ${userId}
      AND blocked_id = (SELECT user_id FROM app_users WHERE player_no = ${playerNo})`;
}
