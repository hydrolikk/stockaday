"use client";

import { createAuthClient } from "@neon/auth/next";

// The browser side of Neon Auth (SPEC §5.6), created once. Only client components import it.
let client: ReturnType<typeof createAuthClient> | undefined;
export const authClient = () => (client ??= createAuthClient());

export type AuthFailure = { code?: string; message?: string } | null;

const MESSAGES: Record<string, string> = {
  USER_ALREADY_EXISTS: "An account with this email already exists. Log in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with this email already exists. Log in instead.",
  INVALID_EMAIL_OR_PASSWORD: "Wrong email or password.",
  PASSWORD_TOO_SHORT: "Use at least 8 characters for the password.",
  INVALID_OTP: "That code is not right. Check the email and try again.",
  OTP_EXPIRED: "That code has expired. Ask for a new one.",
  TOO_MANY_ATTEMPTS: "Too many tries. Ask for a new code.",
  TOO_MANY_REQUESTS: "Too many tries. Wait a minute and try again.",
};

export function failureText(f: AuthFailure, status?: number): string {
  if (status === 429) return MESSAGES.TOO_MANY_REQUESTS;
  return (f?.code && MESSAGES[f.code]) || f?.message || "Something went wrong.";
}

export type AuthAnswer = { failure: AuthFailure; status: number };

/**
 * What Neon Auth answered to a call of `authClient()`. Its toolkit throws a refusal, such as a wrong
 * password, with Neon Auth's answer in `error`, instead of returning it as its types say; both are
 * read here. Anything else, such as no network, is thrown on.
 */
export async function answer(call: Promise<{ error: (AuthFailure & { status?: number }) | null }>): Promise<AuthAnswer> {
  try {
    const { error } = await call;
    return { failure: error, status: error?.status ?? 200 };
  } catch (err) {
    const { error, status } = err as { error?: AuthFailure; status?: number };
    if (error && typeof error === "object" && status) return { failure: error, status };
    throw err;
  }
}

/**
 * Asks Neon Auth to email a code. Straight from the browser when it can: Neon Auth sends 3 a minute per
 * address that calls it, and through our server all visitors have the same one. A network that blocks
 * Neon's address, or a site it does not know (a preview), goes through our server instead.
 */
export async function sendCode(
  neon: string | null, email: string, type: "email-verification" | "forget-password",
): Promise<AuthAnswer> {
  if (neon) {
    try {
      const res = await fetch(`${neon}/email-otp/send-verification-otp`, {
        method: "POST", credentials: "omit", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, type }),
      });
      const failure = res.ok ? null : (await res.json().catch(() => ({}))) as NonNullable<AuthFailure>;
      return { failure, status: res.status };
    } catch {
      // Never left the browser: on to our own server.
    }
  }
  return answer(authClient().emailOtp.sendVerificationOtp({ email, type }));
}

/** POST to an e2e-only test route (AUTH_FAKE=1); returns the failure, if any. */
export async function fakePost(path: string, body: unknown): Promise<AuthAnswer> {
  const res = await fetch(path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  if (res.ok) return { failure: null, status: res.status };
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  return { failure: { code: data.code, message: data.error }, status: res.status };
}
