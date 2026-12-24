import "server-only";
import { PAYING_STATUSES } from "./access";
import { accountsSql } from "./accountsDb";
import { fakeAuth } from "./session";
import { dropPicturesIfEnded } from "./streamPictures";
import { OAUTH, type Platform, type StreamLink, channelFrom } from "./streamRules";

// Streaming channels (SPEC §5.11): the stored links and the token exchange. The website signs
// the player in to Twitch or Kick only to read their channel, then revokes the token; it keeps
// the channel's id and name. In the e2e tests (AUTH_FAKE=1, never on Vercel) nothing is called:
// the sign-in returns a made-up channel.

export const STREAM_COOKIE = "sad_stream_oauth";

/** The platform's app keys, or null when linking it is off. Fake mode needs none. */
export function streamClient(platform: Platform): { id: string; secret: string } | null {
  if (fakeAuth()) return { id: "fake", secret: "fake" };
  const prefix = platform === "twitch" ? "TWITCH" : "KICK";
  const id = process.env[`${prefix}_CLIENT_ID`];
  const secret = process.env[`${prefix}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
}

export async function myStreams(userId: string): Promise<StreamLink[]> {
  return accountsSql()<StreamLink[]>`
    SELECT platform, channel FROM stream_links WHERE user_id = ${userId} ORDER BY platform`;
}

/** Every listed player's channels, by user id. */
export async function streamsOf(userIds: string[]): Promise<Map<string, StreamLink[]>> {
  const out = new Map<string, StreamLink[]>();
  if (!userIds.length) return out;
  const rows = await accountsSql()<(StreamLink & { user_id: string })[]>`
    SELECT user_id, platform, channel FROM stream_links
    WHERE user_id = ANY(${userIds}::text[]) ORDER BY platform`;
  for (const r of rows) {
    const list = out.get(r.user_id) ?? [];
    list.push({ platform: r.platform, channel: r.channel });
    out.set(r.user_id, list);
  }
  return out;
}

/** Saves the link; false if the channel is linked to another account. */
export async function saveStream(userId: string, platform: Platform, channelId: string, channel: string): Promise<boolean> {
  try {
    await accountsSql()`
      INSERT INTO stream_links (user_id, platform, channel_id, channel)
      VALUES (${userId}, ${platform}, ${channelId}, ${channel})
      ON CONFLICT (user_id, platform) DO UPDATE
        SET channel_id = excluded.channel_id, channel = excluded.channel, linked_at = now()`;
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return false; // the channel is someone else's
    throw err;
  }
}

/** Unlinks a channel. Without any channel left, the Streamer plan ends too (SPEC §5.6), and its pictures go. */
export async function removeStream(userId: string, platform: Platform): Promise<void> {
  const sql = accountsSql();
  try {
    await sql.begin(async (tx) => {
      await tx`DELETE FROM stream_links WHERE user_id = ${userId} AND platform = ${platform}`;
      await tx`
        UPDATE app_users SET streamer = false, updated_at = now()
        WHERE user_id = ${userId} AND streamer
          AND NOT EXISTS (SELECT 1 FROM stream_links WHERE user_id = ${userId})`;
    });
  } catch (err) {
    if ((err as { code?: string }).code !== "42703") throw err; // undefined_column: before migration 0034
    await sql`DELETE FROM stream_links WHERE user_id = ${userId} AND platform = ${platform}`;
  }
  await dropPicturesIfEnded(userId);
}

/**
 * Switches an account to the Streamer plan, or back to Free. Returns an error, or null. The
 * conditions are in the UPDATE, so a channel unlinked in the meantime never leaves the plan on.
 */
export async function setStreamer(userId: string, on: boolean): Promise<string | null> {
  try {
    const rows = await accountsSql()`
      UPDATE app_users u SET streamer = ${on}, updated_at = now()
      WHERE user_id = ${userId} AND NOT is_bot AND (NOT ${on}
        OR (EXISTS (SELECT 1 FROM stream_links s WHERE s.user_id = u.user_id)
            AND coalesce(subscription_status, '') <> ALL (${[...PAYING_STATUSES]}::text[])))
      RETURNING 1`;
    if (!on) await dropPicturesIfEnded(userId);
    return rows.length ? null : "Only a free account with a linked Twitch or Kick channel can be a streamer.";
  } catch (err) {
    if ((err as { code?: string }).code !== "42703") throw err; // undefined_column: before migration 0034
    return "The Streamer plan starts after the next nightly update.";
  }
}

const TIMEOUT = 10_000;

/**
 * Trades the sign-in code for a token, reads the channel, and revokes the token. Null when the
 * platform refuses or answers in a shape we don't know.
 */
export async function fetchChannel(
  platform: Platform, code: string, redirectUri: string, verifier: string, fakeChannel?: string,
): Promise<{ id: string; channel: string } | null> {
  if (fakeAuth()) {
    const channel = fakeChannel ?? "fake_streamer";
    return { id: `fake-${platform}-${channel.toLowerCase()}`, channel };
  }
  const client = streamClient(platform);
  if (!client) return null;
  const o = OAUTH[platform];
  const form = new URLSearchParams({
    client_id: client.id, client_secret: client.secret, code,
    grant_type: "authorization_code", redirect_uri: redirectUri,
  });
  if (platform === "kick") form.set("code_verifier", verifier);
  const tokenRes = await fetch(o.token, {
    method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  if (!tokenRes.ok) return null;
  const token = ((await tokenRes.json()) as { access_token?: string }).access_token;
  if (!token) return null;
  try {
    const res = await fetch(
      platform === "twitch" ? "https://api.twitch.tv/helix/users" : "https://api.kick.com/public/v1/channels",
      {
        signal: AbortSignal.timeout(TIMEOUT),
        headers: { Authorization: `Bearer ${token}`, ...(platform === "twitch" ? { "Client-Id": client.id } : {}) },
      },
    );
    return res.ok ? channelFrom(platform, await res.json()) : null;
  } finally {
    await revoke(platform, client, token).catch(() => undefined); // the token is never needed again
  }
}

async function revoke(platform: Platform, client: { id: string; secret: string }, token: string): Promise<void> {
  const o = OAUTH[platform];
  if (platform === "twitch") {
    await fetch(o.revoke, {
      method: "POST", signal: AbortSignal.timeout(TIMEOUT),
      body: new URLSearchParams({ client_id: client.id, token }),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    return;
  }
  await fetch(o.revoke, {
    method: "POST", signal: AbortSignal.timeout(TIMEOUT),
    body: new URLSearchParams({ token, token_type_hint: "access_token" }),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${client.id}:${client.secret}`)}`,
    },
  });
}
