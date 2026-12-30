import "server-only";
import { accountsSql } from "./accountsDb";
import { bucketKey, clientIp, windowStart } from "./rateLimitKeys";
import { fakeAuth } from "./session";

// Fixed-window rate limits (SPEC §5.6), counted in Postgres so they hold across serverless
// instances. A client is a SHA-256 of its IP address and SESSION_SECRET: the table never holds
// an address. Without an accounts database (the demo) nothing is counted, and a database error
// lets the request through rather than lock everyone out.

export interface Limit { scope: string; max: number; windowSec: number }

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Sign-in, sign-up, email codes and password resets: per IP and minute. */
export const authLimit = (): Limit => ({ scope: "auth", max: envInt("RATE_LIMIT_AUTH", 10), windowSec: 60 });
/** The password page of the private site: per IP and ten minutes. */
export const sitePasswordLimit = (): Limit => ({ scope: "site", max: 10, windowSec: 600 });
/** Search box requests (one per keystroke, debounced): per IP and minute. */
export const searchLimit = (): Limit => ({ scope: "search", max: envInt("RATE_LIMIT_SEARCH", 60), windowSec: 60 });

/** Votes and leaderboard name changes: per IP and minute. */
export const voteLimit = (): Limit => ({ scope: "vote", max: envInt("RATE_LIMIT_VOTE", 20), windowSec: 60 });

/** Private leaderboard changes (create, invite, join, leave...): per IP and minute. */
export const boardLimit = (): Limit => ({ scope: "board", max: envInt("RATE_LIMIT_BOARD", 30), windowSec: 60 });

/** Watchlist changes (add, remove, compare): per IP and minute. */
export const watchLimit = (): Limit => ({ scope: "watch", max: envInt("RATE_LIMIT_WATCH", 60), windowSec: 60 });

/** A streamer's picture changes: per IP and minute. */
export const pictureLimit = (): Limit => ({ scope: "picture", max: 20, windowSec: 60 });

/** Notifications read and switched on or off: per IP and minute. */
export const noticeLimit = (): Limit => ({ scope: "notice", max: 30, windowSec: 60 });

/** Reports of a player's name: per IP and minute. */
export const reportLimit = (): Limit => ({ scope: "report", max: 10, windowSec: 60 });

/** Players blocked and unblocked: per IP and minute. */
export const blockLimit = (): Limit => ({ scope: "block", max: 30, windowSec: 60 });

const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;

export interface Verdict { ok: boolean; retryAfter: number }

/** Counts one request; ok is false once the client has used up its window. */
export async function hit(limit: Limit, headers: Headers, nowMs = Date.now()): Promise<Verdict> {
  if (!process.env.ACCOUNTS_DATABASE_URL) return { ok: true, retryAfter: 0 };
  const ip = clientIp(headers);
  // The e2e tests talk to localhost: they are not counted unless a test sets another address on
  // purpose. On Vercel the address is always the client's own.
  if (fakeAuth() && (!ip || LOOPBACK.test(ip))) return { ok: true, retryAfter: 0 };
  const start = windowStart(nowMs, limit.windowSec);
  const retryAfter = Math.max(1, Math.ceil((start.getTime() + limit.windowSec * 1000 - nowMs) / 1000));
  try {
    const sql = accountsSql();
    const bucket = await bucketKey(limit.scope, ip ?? "unknown", process.env.SESSION_SECRET ?? "");
    const [row] = await sql<{ hits: number }[]>`
      INSERT INTO rate_limits (bucket, window_start) VALUES (${bucket}, ${start})
      ON CONFLICT (bucket, window_start) DO UPDATE SET hits = rate_limits.hits + 1
      RETURNING hits`;
    if (Math.random() < 0.02) {
      await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;
    }
    return { ok: row.hits <= limit.max, retryAfter };
  } catch (err) {
    console.error("rate limit check failed", err);
    return { ok: true, retryAfter: 0 };
  }
}

export const TOO_MANY = "Too many tries. Wait a minute and try again.";

export function tooManyResponse(v: Verdict): Response {
  return Response.json(
    { code: "TOO_MANY_REQUESTS", message: TOO_MANY, error: TOO_MANY },
    { status: 429, headers: { "Retry-After": String(v.retryAfter) } },
  );
}
