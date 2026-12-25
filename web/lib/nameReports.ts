import "server-only";
import { accountsSql } from "./accountsDb";
import { displayName } from "./nickname";

// Reports of a player's leaderboard name (SPEC §5.11): made from their profile, decided by an admin
// on /admin. Only names a player chose can be reported, never "Player <n>" or a robot's.

export type Reason = "offensive" | "impersonation";
export const isReason = (v: unknown): v is Reason => v === "offensive" || v === "impersonation";

/** The table is missing until the nightly update after the merge has run migration 0036. */
const missing = (err: unknown) => (err as { code?: string }).code === "42P01";

/** Whether this player already reported that name; null before migration 0036. */
export async function hasReported(reporterId: string | null, userId: string, name: string): Promise<boolean | null> {
  try {
    const rows = await accountsSql()`
      SELECT 1 FROM name_reports WHERE reporter_id = ${reporterId} AND user_id = ${userId} AND name = ${name}`;
    return rows.length > 0;
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

/** Records a report. False when no player shows that name under that number (any more). */
export async function reportName(reporterId: string, playerNo: number, name: string, reason: Reason): Promise<boolean> {
  const [r] = await accountsSql()<{ found: boolean }[]>`
    WITH player AS (
      SELECT user_id, nickname FROM app_users
      WHERE player_no = ${playerNo} AND nickname = ${name} AND user_id <> ${reporterId}
        AND NOT is_bot AND suspended_at IS NULL
    ), report AS (
      INSERT INTO name_reports (user_id, reporter_id, name, reason)
      SELECT user_id, ${reporterId}, nickname, ${reason} FROM player
      ON CONFLICT DO NOTHING
    )
    SELECT EXISTS (SELECT 1 FROM player) AS found`;
  return r.found;
}

export interface ReportedName {
  userId: string;
  name: string;                 // as reported
  now: string | null;           // what the player shows as since, if they changed it
  offensive: number;            // reports for each reason
  impersonation: number;
  reporters: { userId: string; name: string }[];
  lastAt: string;
}

/** The names waiting for an admin, the most reported first; null before migration 0036. */
export async function reportedNames(): Promise<ReportedName[] | null> {
  try {
    const rows = await accountsSql()<{
      user_id: string; name: string; nickname: string | null; player_no: string; offensive: number;
      impersonation: number; last_at: Date; reporters: { user_id: string; nickname: string | null; player_no: number }[];
    }[]>`
      SELECT r.user_id, r.name, u.nickname, u.player_no::text, max(r.created_at) AS last_at,
        count(*) FILTER (WHERE r.reason = 'offensive')::int AS offensive,
        count(*) FILTER (WHERE r.reason = 'impersonation')::int AS impersonation,
        json_agg(json_build_object('user_id', b.user_id, 'nickname', b.nickname, 'player_no', b.player_no)
          ORDER BY r.created_at) AS reporters
      FROM name_reports r
      JOIN app_users u ON u.user_id = r.user_id
      JOIN app_users b ON b.user_id = r.reporter_id
      WHERE r.outcome IS NULL
      GROUP BY r.user_id, r.name, u.nickname, u.player_no
      ORDER BY count(*) DESC, max(r.created_at) DESC`;
    return rows.map((r) => ({
      userId: r.user_id, name: r.name,
      now: r.nickname === r.name ? null : displayName(r.nickname, r.player_no),
      offensive: r.offensive, impersonation: r.impersonation,
      reporters: r.reporters.map((b) => ({ userId: b.user_id, name: displayName(b.nickname, b.player_no) })),
      lastAt: r.last_at.toISOString(),
    }));
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

/** Closes the open reports of a name. Removing it puts "Player <n>" back, if they still use it. */
export async function decideName(userId: string, name: string, outcome: "removed" | "kept"): Promise<void> {
  await accountsSql().begin(async (tx) => {
    await tx`
      UPDATE name_reports SET outcome = ${outcome}, decided_at = now()
      WHERE user_id = ${userId} AND name = ${name} AND outcome IS NULL`;
    if (outcome === "removed") {
      await tx`UPDATE app_users SET nickname = NULL, updated_at = now() WHERE user_id = ${userId} AND nickname = ${name}`;
    }
  });
}

/** Whether an admin removed this name after a report: nobody may pick it again, whatever its case. */
export async function wasRemoved(name: string): Promise<boolean> {
  try {
    const rows = await accountsSql()`
      SELECT 1 FROM name_reports WHERE lower(name) = lower(${name}) AND outcome = 'removed' LIMIT 1`;
    return rows.length > 0;
  } catch (err) {
    if (missing(err)) return false;
    throw err;
  }
}

/** An admin set or cleared a player's name by hand: that settles the open reports of the old name,
 *  and lets the new one be used again if it had been removed. */
export async function nameSetByAdmin(userId: string, before: string | null, after: string | null): Promise<void> {
  if (before === after) return;
  try {
    await accountsSql()`
      UPDATE name_reports SET decided_at = now(),
        outcome = CASE WHEN lower(name) = lower(${after}::text) THEN 'kept' ELSE 'removed' END
      WHERE (user_id = ${userId} AND name = ${before}::text AND outcome IS NULL)
        OR (lower(name) = lower(${after}::text) AND outcome = 'removed')`;
  } catch (err) {
    if (!missing(err)) throw err;
  }
}
