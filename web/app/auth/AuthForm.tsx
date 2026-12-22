"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type AuthFailure, authClient, failureText, fakePost } from "@/lib/authClient";
import styles from "../login/login.module.css";

// Sign-up and sign-in forms (SPEC §5.6). Neon Auth holds the passwords; with AUTH_FAKE=1 (e2e
// only) the form signs in through the test route and ignores the password.
export function AuthForm({ mode, next, fake, google }: {
  mode: "sign-in" | "sign-up"; next: string; fake: boolean; google: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    const name = String(f.get("name") ?? "").trim();
    setPending(true);
    setError(null);
    try {
      let failure: AuthFailure = null;
      let status = 200;
      if (fake) {
        ({ failure, status } = await fakePost("/api/test/sign-in", { email }));
      } else if (mode === "sign-up") {
        failure = (await authClient().signUp.email({ email, password, name: name || email.split("@")[0] })).error;
      } else {
        failure = (await authClient().signIn.email({ email, password })).error;
      }
      if (failure) {
        // Someone who joined with Google has no password here, and may not remember which they used.
        const hint = google && failure.code === "INVALID_EMAIL_OR_PASSWORD"
          ? " If you joined with Google, use the Google button." : "";
        setError(failureText(failure, status) + hint);
        return;
      }
      router.replace(next);
      router.refresh();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      {mode === "sign-up" && (
        <>
          <label htmlFor="name" className={styles.label}>Name <span className="muted">(optional)</span></label>
          <input id="name" name="name" autoComplete="name" className={styles.input} />
        </>
      )}
      <label htmlFor="email" className={styles.label}>Email</label>
      <input id="email" name="email" type="email" required autoFocus autoComplete="email" className={styles.input} />
      <label htmlFor="password" className={styles.label}>Password</label>
      <input
        id="password" name="password" type="password" required={!fake} minLength={fake ? undefined : 8}
        autoComplete={mode === "sign-up" ? "new-password" : "current-password"} className={styles.input}
        aria-describedby={error ? "auth-error" : undefined}
      />
      {mode === "sign-in" && (
        <Link href="/auth/forgot-password" className={styles.small}>Forgot your password?</Link>
      )}
      {error && <p id="auth-error" role="alert" className={styles.error}>{error}</p>}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "One moment…" : mode === "sign-up" ? "Create account" : "Log in"}
      </button>
    </form>
  );
}
