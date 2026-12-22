// Google sign-in (SPEC §5.6): the addresses it uses and what the sign-in page says when it fails.
// Kept free of server imports so the browser and the unit tests can load it.

/**
 * Where Google's sign-in comes back to (app/auth/google/route.ts). Not /auth/callback: the Neon
 * Auth library keeps that one for its pop-up window.
 */
export const GOOGLE_RETURN = "/auth/google";
/** The one-time code Neon Auth adds to that address; its library swaps it for the session. */
export const VERIFIER_PARAM = "neon_auth_session_verifier";

/** Absolute addresses, as Neon Auth needs: a bare path would point at its own server. */
export function googleUrls(origin: string, next: string): { callbackURL: string; errorCallbackURL: string } {
  const q = `?next=${encodeURIComponent(next)}`;
  return { callbackURL: `${origin}${GOOGLE_RETURN}${q}`, errorCallbackURL: `${origin}/auth/sign-in${q}` };
}

const FAILED = "Google sign-in did not work. Try again, or use your email and password.";
// The account exists with a password and an email nobody has confirmed: it may be someone else's
// doing, so Neon Auth will not join the two until the email's owner has confirmed it.
const NOT_CONFIRMED = "An account with this email already exists, but the email was never confirmed. "
  + "Log in with your password and confirm it on your account page; Google will work after that. "
  + "No password? Use “Forgot your password?”.";
const TEXT: Record<string, string> = {
  access_denied: "You cancelled the Google sign-in.",
  account_not_linked: NOT_CONFIRMED,
  unable_to_link_account: NOT_CONFIRMED,
  banned: "This account is suspended.",
};

/**
 * What to say for the `error` code in the address, or undefined without one. Only our own
 * sentences: anyone can put a text in a link, so nothing from the address is ever shown.
 */
export function googleErrorText(code: string | string[] | undefined): string | undefined {
  const c = Array.isArray(code) ? code[0] : code;
  if (!c) return undefined;
  return Object.hasOwn(TEXT, c.toLowerCase()) ? TEXT[c.toLowerCase()] : FAILED;
}
