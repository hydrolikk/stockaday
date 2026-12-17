// The pure parts of the rate limits (lib/rateLimit.ts), kept apart so unit tests can load them.

/** The client's IP: Vercel sets x-real-ip and x-forwarded-for itself, so they can be trusted there. */
export function clientIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || null;
}

export function windowStart(nowMs: number, windowSec: number): Date {
  const w = windowSec * 1000;
  return new Date(Math.floor(nowMs / w) * w);
}

export async function bucketKey(scope: string, ip: string, secret: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${scope}|${ip}|${secret}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return `${scope}:${Buffer.from(digest).toString("base64url").slice(0, 32)}`;
}
