// Shared-password gate (SPEC §5.1). Tokens are "<expiry-ms>.<hmac>", signed with SESSION_SECRET.
// Uses Web Crypto so it works in the proxy and in server functions alike.

export const SESSION_COOKIE = "sotd_session";
export const SESSION_DAYS = 30;

const enc = new TextEncoder();

function b64url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

/** Compares two strings in time independent of where they differ. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function createToken(secret: string, now = Date.now()): Promise<string> {
  const exp = String(now + SESSION_DAYS * 86_400_000);
  return `${exp}.${await hmac(secret, exp)}`;
}

export async function verifyToken(
  token: string | undefined, secret: string, now = Date.now(),
): Promise<boolean> {
  if (!token || !secret) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  return safeEqual(sig, await hmac(secret, exp));
}

/** Only same-site paths may be used as the post-login destination. */
export function safeNextPath(next: string | string[] | null | undefined): string {
  if (typeof next !== "string") return "/"; // written twice in an address, it comes as a list
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  // Browsers drop tabs and line breaks from an address, so "/<tab>/evil.example" would leave the site.
  if (/[\u0000-\u001f\u007f]/.test(next)) return "/";
  return next;
}

/** Minimum REVALIDATE_SECRET length: a short or empty secret must never open the endpoint. */
export const MIN_REVALIDATE_SECRET = 16;

/**
 * True if an `Authorization: Bearer <secret>` header carries `secret` (the nightly job's call
 * to /api/revalidate). False whenever the secret is unset or shorter than 16 characters.
 */
export function bearerMatches(header: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_REVALIDATE_SECRET || !header) return false;
  const m = /^Bearer (.+)$/.exec(header);
  return !!m && safeEqual(m[1], secret);
}

/** "<value>.<hmac>": a value the browser may hold but not forge (the e2e fake sign-in). */
export async function signValue(secret: string, value: string): Promise<string> {
  return `${encodeURIComponent(value)}.${await hmac(secret, value)}`;
}

export async function verifyValue(token: string | undefined, secret: string): Promise<string | null> {
  if (!token || !secret) return null;
  const i = token.lastIndexOf(".");
  if (i <= 0) return null;
  const value = decodeURIComponent(token.slice(0, i));
  return safeEqual(token.slice(i + 1), await hmac(secret, value)) ? value : null;
}
