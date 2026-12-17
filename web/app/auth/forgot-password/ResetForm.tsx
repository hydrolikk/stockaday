"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type AuthFailure, authClient, failureText, fakePost } from "@/lib/authClient";
import styles from "../../login/login.module.css";

// Password reset by emailed code (SPEC §5.6): codes work on Neon's shared email service, where
// reset links need the site's own SMTP. Step one never says whether the address has an account.
export function ResetForm({ fake }: { fake: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(work: () => Promise<{ failure: AuthFailure; status: number }>, done: () => void) {
    setPending(true);
    setError(null);
    try {
      const { failure, status } = await work();
      if (failure) setError(failureText(failure, status));
      else done();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setPending(false);
    }
  }

  function sendCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const address = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    run(async () => {
      if (fake) return fakePost("/api/test/otp", { action: "send" });
      const r = await authClient().emailOtp.sendVerificationOtp({ email: address, type: "forget-password" });
      return { failure: r.error, status: r.error?.status ?? 200 };
    }, () => setEmail(address));
  }

  function reset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const otp = String(f.get("otp") ?? "").trim();
    const password = String(f.get("password") ?? "");
    run(async () => {
      if (fake) return fakePost("/api/test/otp", { action: "reset", email, otp, password });
      const r = await authClient().emailOtp.resetPassword({ email: email!, otp, password });
      return { failure: r.error, status: r.error?.status ?? 200 };
    }, () => router.replace("/auth/sign-in?reset=1"));
  }

  const errorLine = error && <p id="auth-error" role="alert" className={styles.error}>{error}</p>;

  if (!email) {
    return (
      <form onSubmit={sendCode} className={styles.form}>
        <label htmlFor="email" className={styles.label}>Email</label>
        <input id="email" name="email" type="email" required autoFocus autoComplete="email" className={styles.input} />
        {errorLine}
        <button type="submit" disabled={pending} className={styles.button}>
          {pending ? "One moment…" : "Email me a code"}
        </button>
      </form>
    );
  }
  return (
    <form onSubmit={reset} className={styles.form}>
      <p data-testid="flash" style={{ margin: 0 }}>
        If an account exists for <strong>{email}</strong>, we have emailed it a 6-digit code.
        It may take a minute to arrive; check your spam folder too.
      </p>
      <label htmlFor="otp" className={styles.label}>Code</label>
      <input
        id="otp" name="otp" required autoFocus inputMode="numeric" autoComplete="one-time-code"
        pattern="[0-9]{6}" maxLength={6} className={styles.input}
      />
      <label htmlFor="password" className={styles.label}>New password</label>
      <input
        id="password" name="password" type="password" required minLength={8}
        autoComplete="new-password" className={styles.input}
      />
      {errorLine}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "One moment…" : "Set new password"}
      </button>
      <button type="button" className={styles.linkButton} onClick={() => { setEmail(null); setError(null); }}>
        Use another email
      </button>
    </form>
  );
}
