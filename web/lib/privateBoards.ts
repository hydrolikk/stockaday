import "server-only";
import type postgres from "postgres";
import { accountsSql } from "./accountsDb";
import { BLOCKED_NAME, blockedBy, hasBlocked } from "./blocks";
import { JOIN_CODE_PATTERN, MAX_JOINED, MAX_MEMBERS, MAX_PENDING_INVITES, newJoinCode } from "./boardRules";
import { displayName } from "./nickname";

// Private leaderboards (SPEC §5.11): account data, through web_app. Every write checks who is
// asking against the board's owner or members here, whatever the caller already checked.

export interface PlayerRef { userId: string; name: string }

export interface OwnedBoard {
  id: number;
  name: string;
  joinCode: string;
  members: (PlayerRef & { joinedAt: string; owner: boolean })[];
  pending: PlayerRef[];
}

export interface BoardSummary {
  id: number;
  name: string;
  owner: string;          // the owner's leaderboard name, unless the viewer blocked them
  ownerNo: number;
  members: number;
}

export interface MyBoards {
  owned: OwnedBoard | null;
  joined: BoardSummary[];     // boards of others the player is in
  invites: BoardSummary[];    // invitations waiting for an answer
}

type Sql = postgres.Sql | postgres.TransactionSql;

type SummaryRow = {
  board_id: string; name: string; owner_id: string; nickname: string | null; player_no: string; members: number;
};

const summaryRows = (db: Sql, where: postgres.PendingQuery<postgres.Row[]>) => db<SummaryRow[]>`
  SELECT b.board_id::text, b.name, b.owner_id, u.nickname, u.player_no::text,
         (SELECT count(*)::int FROM private_board_members m WHERE m.board_id = b.board_id) AS members
  FROM private_boards b JOIN app_users u ON u.user_id = b.owner_id
  WHERE ${where} ORDER BY b.name, b.board_id`;

const toSummary = (r: SummaryRow, blocked: Set<string> | null): BoardSummary => ({
  id: Number(r.board_id), name: r.name, members: r.members, ownerNo: Number(r.player_no),
  owner: blocked?.has(r.owner_id) ? BLOCKED_NAME : displayName(r.nickname, r.player_no),
});

export async function myBoards(userId: string): Promise<MyBoards> {
  const db = accountsSql();
  const [own] = await db<{ board_id: string; name: string; join_code: string }[]>`
    SELECT board_id::text, name, join_code FROM private_boards WHERE owner_id = ${userId}`;
  let owned: OwnedBoard | null = null;
  if (own) {
    const id = Number(own.board_id);
    const [members, pending] = await Promise.all([
      db<{ user_id: string; nickname: string | null; player_no: string; joined_at: Date }[]>`
        SELECT m.user_id, u.nickname, u.player_no::text, m.joined_at FROM private_board_members m
        JOIN app_users u USING (user_id) WHERE m.board_id = ${id} ORDER BY m.joined_at, u.player_no`,
      db<{ user_id: string; nickname: string | null; player_no: string }[]>`
        SELECT i.user_id, u.nickname, u.player_no::text FROM private_board_invites i
        JOIN app_users u USING (user_id) WHERE i.board_id = ${id} ORDER BY i.invited_at, u.player_no`,
    ]);
    owned = {
      id, name: own.name, joinCode: own.join_code,
      members: members.map((m) => ({
        userId: m.user_id, name: displayName(m.nickname, m.player_no),
        joinedAt: m.joined_at.toISOString(), owner: m.user_id === userId,
      })),
      pending: pending.map((p) => ({ userId: p.user_id, name: displayName(p.nickname, p.player_no) })),
    };
  }
  const [blocked, joined, invites] = await Promise.all([
    blockedBy(userId),
    summaryRows(db, db`b.owner_id <> ${userId} AND b.board_id IN
      (SELECT board_id FROM private_board_members WHERE user_id = ${userId})`),
    summaryRows(db, db`b.board_id IN (SELECT board_id FROM private_board_invites WHERE user_id = ${userId})`),
  ]);
  return {
    owned, joined: joined.map((r) => toSummary(r, blocked)),
    // An invitation from a blocked player waits unseen: to them it looks unanswered.
    invites: invites.filter((r) => !blocked?.has(r.owner_id)).map((r) => toSummary(r, blocked)),
  };
}

/** The boards a player can view on the leaderboard: their own first, then the others. */
export async function viewerBoards(userId: string): Promise<BoardSummary[]> {
  const db = accountsSql();
  const rows = await summaryRows(db, db`b.board_id IN
    (SELECT board_id FROM private_board_members WHERE user_id = ${userId})`);
  const [own] = await db<{ board_id: string }[]>`SELECT board_id::text FROM private_boards WHERE owner_id = ${userId}`;
  const blocked = rows.length ? await blockedBy(userId) : null;
  const list = rows.map((r) => toSummary(r, blocked));
  return own ? [...list.filter((b) => b.id === Number(own.board_id)), ...list.filter((b) => b.id !== Number(own.board_id))] : list;
}

/** A board found by its join link, as the viewer may see it, for the join page. */
export async function boardByCode(code: string, viewerId: string | null): Promise<BoardSummary | null> {
  if (!JOIN_CODE_PATTERN.test(code)) return null;
  const db = accountsSql();
  const [r] = await summaryRows(db, db`b.join_code = ${code}`);
  return r ? toSummary(r, viewerId ? await blockedBy(viewerId) : null) : null;
}

export async function isMember(userId: string, boardId: number): Promise<boolean> {
  const [r] = await accountsSql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM private_board_members WHERE board_id = ${boardId} AND user_id = ${userId}`;
  return r.n > 0;
}

export type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
const OK: Result = { ok: true };

export async function createBoard(userId: string, name: string): Promise<Result> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await accountsSql().begin(async (tx) => {
        const [b] = await tx<{ board_id: string }[]>`
          INSERT INTO private_boards (owner_id, name, join_code) VALUES (${userId}, ${name}, ${newJoinCode()})
          RETURNING board_id::text`;
        await tx`INSERT INTO private_board_members (board_id, user_id) VALUES (${b.board_id}, ${userId})`;
      });
      return OK;
    } catch (err) {
      const e = err as { code?: string; constraint_name?: string };
      if (e.code !== "23505") throw err;
      if (e.constraint_name !== "private_boards_join_code_key") return fail("You already have a private leaderboard.");
      // A join code clash (unlikely): try another.
    }
  }
  throw new Error("Could not make a unique join code");
}

export async function renameBoard(ownerId: string, name: string): Promise<Result> {
  const rows = await accountsSql()`
    UPDATE private_boards SET name = ${name}, updated_at = now() WHERE owner_id = ${ownerId} RETURNING 1`;
  return rows.length ? OK : fail("You have no private leaderboard.");
}

export async function deleteBoard(ownerId: string): Promise<void> {
  await accountsSql()`DELETE FROM private_boards WHERE owner_id = ${ownerId}`;
}

export async function resetJoinCode(ownerId: string): Promise<void> {
  await accountsSql()`
    UPDATE private_boards SET join_code = ${newJoinCode()}, updated_at = now() WHERE owner_id = ${ownerId}`;
}

/** Finds a player by leaderboard name: their nickname (any case) or "Player <n>". */
async function findPlayer(db: Sql, name: string): Promise<{ user_id: string; is_bot: boolean } | undefined> {
  const n = /^player\s*(\d{1,12})$/i.exec(name.trim());
  const [r] = n
    ? await db<{ user_id: string; is_bot: boolean }[]>`SELECT user_id, is_bot FROM app_users WHERE player_no = ${n[1]} AND nickname IS NULL`
    : await db<{ user_id: string; is_bot: boolean }[]>`SELECT user_id, is_bot FROM app_users WHERE lower(nickname) = lower(${name.trim()})`;
  return r;
}

export async function invitePlayer(ownerId: string, playerName: string): Promise<Result> {
  return accountsSql().begin(async (tx) => {
    const [b] = await tx<{ board_id: string }[]>`
      SELECT board_id::text FROM private_boards WHERE owner_id = ${ownerId} FOR UPDATE`;
    if (!b) return fail("Create your private leaderboard first.");
    const player = await findPlayer(tx, playerName);
    if (!player) return fail("No player has that leaderboard name.");
    if (player.user_id === ownerId) return fail("You are already in your leaderboard.");
    if (player.is_bot) return fail("That player is a robot: robots can't join private leaderboards.");
    if (await hasBlocked(tx, ownerId, player.user_id)) return fail("You blocked that player. Unblock them first.");
    const [c] = await tx<{ member: boolean; invited: boolean; members: number; pending: number }[]>`
      SELECT EXISTS (SELECT 1 FROM private_board_members WHERE board_id = ${b.board_id} AND user_id = ${player.user_id}) AS member,
             EXISTS (SELECT 1 FROM private_board_invites WHERE board_id = ${b.board_id} AND user_id = ${player.user_id}) AS invited,
             (SELECT count(*)::int FROM private_board_members WHERE board_id = ${b.board_id}) AS members,
             (SELECT count(*)::int FROM private_board_invites WHERE board_id = ${b.board_id}) AS pending`;
    if (c.member) return fail("That player is already a member.");
    if (c.invited) return fail("That player is already invited.");
    if (c.members >= MAX_MEMBERS) return fail(`Your leaderboard is full (${MAX_MEMBERS} members).`);
    if (c.pending >= MAX_PENDING_INVITES) {
      return fail(`You have ${MAX_PENDING_INVITES} invitations waiting. Cancel some, or share the join link.`);
    }
    await tx`INSERT INTO private_board_invites (board_id, user_id) VALUES (${b.board_id}, ${player.user_id})`;
    return OK;
  });
}

export async function cancelInvite(ownerId: string, userId: string): Promise<void> {
  await accountsSql()`
    DELETE FROM private_board_invites WHERE user_id = ${userId}
      AND board_id = (SELECT board_id FROM private_boards WHERE owner_id = ${ownerId})`;
}

export async function removeMember(ownerId: string, userId: string): Promise<void> {
  if (userId === ownerId) return;
  await accountsSql()`
    DELETE FROM private_board_members WHERE user_id = ${userId}
      AND board_id = (SELECT board_id FROM private_boards WHERE owner_id = ${ownerId})`;
}

/** Adds the player to the board, keeping the limits; the caller's transaction holds the locks. */
async function join(tx: postgres.TransactionSql, userId: string, boardId: number | string): Promise<Result> {
  // Lock the board (its member count) and the player (their count of boards).
  const [b] = await tx<{ owner_id: string }[]>`
    SELECT owner_id FROM private_boards WHERE board_id = ${boardId} FOR UPDATE`;
  if (!b) return fail("That private leaderboard no longer exists.");
  await tx`SELECT 1 FROM app_users WHERE user_id = ${userId} FOR UPDATE`;
  const [c] = await tx<{ member: boolean; members: number; joined: number }[]>`
    SELECT EXISTS (SELECT 1 FROM private_board_members WHERE board_id = ${boardId} AND user_id = ${userId}) AS member,
           (SELECT count(*)::int FROM private_board_members WHERE board_id = ${boardId}) AS members,
           (SELECT count(*)::int FROM private_board_members m JOIN private_boards o USING (board_id)
             WHERE m.user_id = ${userId} AND o.owner_id <> ${userId}) AS joined`;
  if (c.member) {
    await tx`DELETE FROM private_board_invites WHERE board_id = ${boardId} AND user_id = ${userId}`;
    return OK;
  }
  if (await hasBlocked(tx, b.owner_id, userId)) return fail("You can't join this private leaderboard.");
  if (c.members >= MAX_MEMBERS) return fail(`That leaderboard is full (${MAX_MEMBERS} members).`);
  if (b.owner_id !== userId && c.joined >= MAX_JOINED) {
    return fail(`You are in ${MAX_JOINED} private leaderboards already. Leave one first.`);
  }
  await tx`INSERT INTO private_board_members (board_id, user_id) VALUES (${boardId}, ${userId})`;
  await tx`DELETE FROM private_board_invites WHERE board_id = ${boardId} AND user_id = ${userId}`;
  return OK;
}

export async function acceptInvite(userId: string, boardId: number): Promise<Result> {
  return accountsSql().begin(async (tx) => {
    const [i] = await tx`SELECT 1 FROM private_board_invites WHERE board_id = ${boardId} AND user_id = ${userId}`;
    if (!i) return fail("That invitation is no longer open.");
    return join(tx, userId, boardId);
  });
}

export async function declineInvite(userId: string, boardId: number): Promise<void> {
  await accountsSql()`DELETE FROM private_board_invites WHERE board_id = ${boardId} AND user_id = ${userId}`;
}

/** Joins through a join link; returns the board's id on success. */
export async function joinByCode(userId: string, code: string): Promise<Result & { boardId?: number }> {
  if (!JOIN_CODE_PATTERN.test(code)) return fail("That join link is not valid.");
  return accountsSql().begin(async (tx) => {
    const [b] = await tx<{ board_id: string }[]>`SELECT board_id::text FROM private_boards WHERE join_code = ${code}`;
    if (!b) return fail("That join link is not valid. Ask for a new one.");
    const r = await join(tx, userId, b.board_id);
    return r.ok ? { ok: true as const, boardId: Number(b.board_id) } : r;
  });
}

/** Leaves a board of someone else's; owners delete theirs instead. */
export async function leaveBoard(userId: string, boardId: number): Promise<void> {
  await accountsSql()`
    DELETE FROM private_board_members WHERE board_id = ${boardId} AND user_id = ${userId}
      AND board_id NOT IN (SELECT board_id FROM private_boards WHERE owner_id = ${userId})`;
}
