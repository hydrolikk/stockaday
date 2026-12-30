// Streaming channels (SPEC §5.11): the pure part. Which platforms there are, their OAuth
// addresses, the sign-in link and the channel's public address. lib/streams.ts does the rest.

export type Platform = "twitch" | "kick";
export const PLATFORMS: readonly Platform[] = ["twitch", "kick"];
export const PLATFORM_LABEL: Record<Platform, string> = { twitch: "Twitch", kick: "Kick" };

export interface StreamLink { platform: Platform; channel: string }

export function isPlatform(x: unknown): x is Platform {
  return x === "twitch" || x === "kick";
}

/** A channel name as the platforms write it in their addresses. */
export function validChannel(x: unknown): x is string {
  return typeof x === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(x);
}

export function channelUrl(l: StreamLink): string {
  const name = encodeURIComponent(l.channel.toLowerCase());
  return l.platform === "twitch" ? `https://www.twitch.tv/${name}` : `https://kick.com/${name}`;
}

export const OAUTH = {
  twitch: {
    authorize: "https://id.twitch.tv/oauth2/authorize",
    token: "https://id.twitch.tv/oauth2/token",
    revoke: "https://id.twitch.tv/oauth2/revoke",
    scope: "", // reading the user's own login needs no scope
  },
  kick: {
    authorize: "https://id.kick.com/oauth/authorize",
    token: "https://id.kick.com/oauth/token",
    revoke: "https://id.kick.com/oauth/revoke",
    scope: "user:read channel:read",
  },
} as const;

/** Where the player signs in to the platform. Kick requires PKCE (S256); Twitch takes none. */
export function authorizeUrl(
  platform: Platform, clientId: string, redirectUri: string, state: string, challenge: string,
): string {
  const u = new URL(OAUTH[platform].authorize);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", OAUTH[platform].scope);
  u.searchParams.set("state", state);
  if (platform === "kick") {
    u.searchParams.set("code_challenge", challenge);
    u.searchParams.set("code_challenge_method", "S256");
  } else {
    u.searchParams.set("force_verify", "true"); // always ask, so a shared browser can't link the wrong account
  }
  return u.toString();
}

/** The OAuth round trip's own state, kept in a signed cookie for ten minutes. */
export interface Pending {
  platform: Platform; state: string; verifier: string; userId: string; expires: number;
  fake?: string; // e2e only: the made-up channel to link
}

export const PENDING_MINUTES = 10;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A random URL-safe string: the OAuth state and the PKCE verifier (43 characters). */
export function randomToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** The PKCE S256 challenge of a verifier (RFC 7636). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export function readPending(raw: string | null, now = Date.now()): Pending | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Pending;
    if (!isPlatform(p.platform) || typeof p.state !== "string" || typeof p.verifier !== "string"
      || typeof p.userId !== "string" || typeof p.expires !== "number" || p.expires < now) return null;
    return p;
  } catch {
    return null;
  }
}

/** The channel in a platform's user reply: Twitch's helix/users, Kick's public/v1/channels. */
export function channelFrom(platform: Platform, body: unknown): { id: string; channel: string } | null {
  const row = (body as { data?: unknown[] } | null)?.data?.[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const id = platform === "twitch" ? row.id : (row.broadcaster_user_id ?? row.user_id);
  const channel = platform === "twitch" ? row.login : (row.slug ?? row.name);
  if ((typeof id !== "string" && typeof id !== "number") || !validChannel(channel)) return null;
  return { id: String(id), channel };
}

const LINK_ERRORS: Record<string, string> = {
  denied: "The link was cancelled.",
  expired: "That took too long or came from another browser. Try again.",
  failed: "The platform did not answer as expected. Try again in a moment.",
  taken: "That channel is already linked to another account.",
  off: "Linking that platform is not available yet.",
};

/**
 * What the account page says after a link or an unlink, from the `stream` word in its address.
 * Anyone can write anything there: a word that is not one of ours says nothing.
 */
export function linkResult(result: unknown): { flash?: string; error?: string } {
  if (typeof result !== "string") return {};
  if (result === "unlinked") return { flash: "The channel is unlinked." };
  const linked = PLATFORMS.find((p) => result === `linked-${p}`);
  if (linked) return { flash: `Your ${PLATFORM_LABEL[linked]} channel is linked.` };
  return Object.hasOwn(LINK_ERRORS, result) ? { error: LINK_ERRORS[result] } : {};
}
