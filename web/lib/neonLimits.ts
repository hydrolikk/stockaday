// Neon Auth's own limits (SPEC §5.6). It counts tries by the address that calls it, and what calls it
// is our server: all visitors share one count. So each visitor gets less than the whole, and when the
// count is used up anyway we wait for room instead of refusing. Pure, unit-tested.

type Share = { max: number; windowSec: number };

/**
 * One visitor's share of each count. Measured on Neon in December 2026: 5 every 10 seconds for a
 * sign-in or a sign-up; 3 a minute for sending a code; 9 a minute for checking one. Our windows and
 * Neon's do not start together, so twice the share has to stay below Neon's number.
 */
const SHARES: Record<string, Share> = {
  "sign-in/email": { max: 2, windowSec: 10 },
  "sign-up/email": { max: 2, windowSec: 10 },
  "email-otp/send-verification-otp": { max: 1, windowSec: 60 },
  "email-otp/verify-email": { max: 4, windowSec: 60 },
  "email-otp/reset-password": { max: 4, windowSec: 60 },
};

/** The calls that check a password, or send or check an emailed code. */
export const isCounted = (path: string) => Object.hasOwn(SHARES, path);

/** One visitor's limit for one of those calls. */
export const shareOf = (path: string) => ({ scope: `neon:${path}`, ...SHARES[path] });

const WAIT_MS = 2_500;
const MAX_WAITS = 7; // under 20 seconds in all, so two of Neon's 10-second windows

/**
 * Makes the call, and again while Neon Auth answers that its count is used up. It says so before it
 * looks at the request, so nothing is done twice.
 */
export async function whenThereIsRoom(call: () => Promise<Response>): Promise<Response> {
  for (let waits = 0; ; waits++) {
    const res = await call();
    if (res.status !== 429 || waits === MAX_WAITS) return res;
    // Not all at the same instant, or the same visitors would lose every time.
    await new Promise((r) => setTimeout(r, WAIT_MS * (0.8 + Math.random() * 0.4)));
  }
}
