import "server-only";
import type { Account } from "./access";
import { accountsSql } from "./accountsDb";
import { sql } from "./db";
import { toAccount } from "./viewer";

// Queries behind the admin dashboard (SPEC §5.6). Accounts through web_app, job runs through
// the read-only role like every other page.

export async function listUsers(q: string): Promise<Account[]> {
  const like = `%${q.trim().toLowerCase().replace(/[%_\\]/g, "\\$&")}%`;
  const rows = await accountsSql()<Parameters<typeof toAccount>[0][]>`
    SELECT * FROM app_users
    WHERE NOT is_bot AND (${q.trim() === ""} OR lower(email) LIKE ${like} OR lower(coalesce(name, '')) LIKE ${like}
      OR lower(coalesce(nickname, '')) LIKE ${like})
    ORDER BY created_at DESC LIMIT 200`;
  return rows.map(toAccount);
}

export interface UserCounts { total: number; paying: number; free_access: number; streamers: number; waiting: number; new_7d: number; bots: number }

/** People's accounts only: the robot players (SPEC §5.11) are counted apart. */

export async function userCounts(): Promise<UserCounts> {
  const [r] = await accountsSql()<UserCounts[]>`
    SELECT count(*) FILTER (WHERE NOT is_bot)::int AS total,
      count(*) FILTER (WHERE subscription_status IN ('active','trialing','past_due'))::int AS paying,
      count(*) FILTER (WHERE premium_override)::int AS free_access,
      -- Through JSON, so the page also works before migration 0034 adds the column.
      count(*) FILTER (WHERE to_jsonb(u) ->> 'streamer' = 'true')::int AS streamers,
      count(*) FILTER (WHERE NOT approved AND NOT is_bot)::int AS waiting,
      count(*) FILTER (WHERE created_at > now() - interval '7 days' AND NOT is_bot)::int AS new_7d,
      count(*) FILTER (WHERE is_bot)::int AS bots
    FROM app_users u`;
  return r;
}

export async function listInvites(): Promise<{ email: string; invitedAt: string; invitedBy: string | null }[]> {
  const rows = await accountsSql()<{ email: string; invited_at: Date; invited_by: string | null }[]>`
    SELECT email, invited_at, invited_by FROM invites ORDER BY invited_at DESC`;
  return rows.map((r) => ({ email: r.email, invitedAt: r.invited_at.toISOString(), invitedBy: r.invited_by }));
}

export interface JobHealth {
  job: string; status: string; startedAt: string; finishedAt: string | null;
  error: string | null; failures7d: number;
}

/** The last run of every job, and how many runs failed in the last seven days. */
export async function jobHealth(): Promise<JobHealth[]> {
  const rows = await sql<{
    job: string; status: string; started_at: Date; finished_at: Date | null; error: string | null; failures: number;
  }[]>`
    SELECT DISTINCT ON (r.job) r.job, r.status, r.started_at, r.finished_at, r.error,
      (SELECT count(*)::int FROM job_runs f WHERE f.job = r.job AND f.status = 'failed'
         AND f.started_at > now() - interval '7 days') AS failures
    FROM job_runs r ORDER BY r.job, r.started_at DESC`;
  return rows.map((r) => ({
    job: r.job, status: r.status, startedAt: r.started_at.toISOString(),
    finishedAt: r.finished_at?.toISOString() ?? null, error: r.error, failures7d: r.failures,
  }));
}

export async function dataFreshness(): Promise<{ latestSession: string | null; latestPick: string | null }> {
  const [r] = await sql<{ s: string | null; p: string | null }[]>`
    SELECT (SELECT max(session_date)::text FROM daily_prices) AS s,
           (SELECT max(pick_date)::text FROM stock_of_the_day) AS p`;
  return { latestSession: r.s, latestPick: r.p };
}
