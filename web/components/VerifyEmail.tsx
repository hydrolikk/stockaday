"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type AuthAnswer, answer, authClient, failureText, fakePost, sendCode } from "@/lib/authClient";
import styles from "./VerifyEmail.module.css";

// Email verification by code (SPEC §5.6). Needed to vote and to choose a leaderboard name, so one
// person cannot play as many, and to pay, so receipts and account emails reach a real inbox. It sits
// at the top of the account page and, `inline`, in the vote box (§5.11), so nobody has to leave it.
export interface VerifyEmailProps {
  email: string; fake: boolean; neon: string | null; // Neon Auth's address
}

export function VerifyEmail({ email, fake, neon, inline = false, onConfirmed }: VerifyEmailProps & {
  inline?: boolean;
  onConfirmed?: () => void; // instead of the account page's thanks
}) {
  const router = useRouter();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(work: () => Promise<AuthAnswer>, done: () => void | Promise<void>) {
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

  const send = () => run(() => fake ? fakePost("/api/test/otp", { action: "send" })
    : sendCode(neon, email, "email-verification"), () => setSent(true));

  function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const otp = String(new FormData(e.currentTarget).get("otp") ?? "").trim();
    run(() => fake ? fakePost("/api/test/otp", { action: "verify", otp })
      : answer(authClient().emailOtp.verifyEmail({ email, otp })), async () => {
      // Refresh the cached session so the server sees the new state.
      if (!fake) await authClient().getSession({ query: { disableCookieCache: true } });
      if (onConfirmed) onConfirmed();
      else router.replace("/account?verified=1");
      router.refresh();
    });
  }

  return (
    <div className={inline ? styles.inline : styles.card} data-testid="verify-email">
      <p style={{ margin: 0 }}>
        {inline ? (
          <><strong>One step left: confirm your email address.</strong> It keeps the game to one vote per person.</>
        ) : (
          <><strong>Confirm your email address.</strong> You need it to vote, to choose a
          leaderboard name and to become a member.</>
        )}
      </p>
      {!sent ? (
        <button type="button" onClick={send} disabled={pending} className={inline ? styles.primary : styles.secondary}>
          {pending ? "Sending…" : "Email me a code"}
        </button>
      ) : (
        <form onSubmit={verify} className={styles.form}>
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
