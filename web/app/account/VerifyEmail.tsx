"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type AuthFailure, authClient, failureText, fakePost } from "@/lib/authClient";
import styles from "./account.module.css";

// Email verification by code (SPEC §5.6). A member must verify before paying, so receipts and
// account emails reach a real inbox.
export function VerifyEmail({ email, fake }: { email: string; fake: boolean }) {
  const router = useRouter();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(work: () => Promise<{ failure: AuthFailure; status: number }>, done: () => void | Promise<void>) {
    setPending(true);
    setError(null);
    try {
      const { failure, status } = await work();
      if (failure) setError(failureText(failure, status));
      else await done();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setPending(false);
    }
  }

  const send = () => run(async () => {
    if (fake) return fakePost("/api/test/otp", { action: "send" });
    const r = await authClient().emailOtp.sendVerificationOtp({ email, type: "email-verification" });
    return { failure: r.error, status: r.error?.status ?? 200 };
  }, () => setSent(true));

  function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const otp = String(new FormData(e.currentTarget).get("otp") ?? "").trim();
    run(async () => {
      if (fake) return fakePost("/api/test/otp", { action: "verify", otp });
      const r = await authClient().emailOtp.verifyEmail({ email, otp });
      return { failure: r.error, status: r.error?.status ?? 200 };
    }, async () => {
      // Refresh the cached session so the server sees the new state.
      if (!fake) await authClient().getSession({ query: { disableCookieCache: true } });
      router.replace("/account?verified=1");
      router.refresh();
    });
  }

  return (
    <div className={styles.verify} data-testid="verify-email">
      <p style={{ margin: 0 }}>
        <strong>Confirm your email address.</strong> We need it before you can become a member,
        so receipts and account emails reach you.
      </p>
      {!sent ? (
        <button type="button" onClick={send} disabled={pending} className={styles.secondary}>
          {pending ? "Sending…" : "Email me a code"}
        </button>
      ) : (
        <form onSubmit={verify} className={styles.verifyForm}>
          <label htmlFor="otp">Code sent to {email}</label>
          <input
            id="otp" name="otp" required autoFocus inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" maxLength={6} className={styles.input}
          />
          <button type="submit" disabled={pending} className={styles.primary}>
            {pending ? "Checking…" : "Confirm"}
          </button>
          <button type="button" onClick={send} disabled={pending} className={styles.linkButton}>
            Send a new code
          </button>
        </form>
      )}
      {error && <p role="alert" style={{ margin: 0, fontWeight: 600 }}>{error}</p>}
    </div>
  );
}
