"use client";

import { createAuthClient } from "@neon/auth/next";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import styles from "../login/login.module.css";

// Sign-up and sign-in forms (SPEC §5.6). Neon Auth holds the passwords; with AUTH_FAKE=1 (e2e
// only) the form signs in through the test route and ignores the password.
let client: ReturnType<typeof createAuthClient> | undefined;
const authClient = () => (client ??= createAuthClient());

const MESSAGES: Record<string, string> = {
  USER_ALREADY_EXISTS: "An account with this email already exists. Sign in instead.",
  INVALID_EMAIL_OR_PASSWORD: "Wrong email or password.",
  PASSWORD_TOO_SHORT: "Use at least 8 characters for the password.",
};

export function AuthForm({ mode, next, fake }: { mode: "sign-in" | "sign-up"; next: string; fake: boolean }) {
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
      let failure: { code?: string; message?: string } | null = null;
      if (fake) {
        const res = await fetch("/api/test/sign-in", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }),
        });
        if (!res.ok) failure = { message: ((await res.json()) as { error?: string }).error };
      } else if (mode === "sign-up") {
        failure = (await authClient().signUp.email({ email, password, name: name || email.split("@")[0] })).error;
      } else {
        failure = (await authClient().signIn.email({ email, password })).error;
      }
      if (failure) {
        setError((failure.code && MESSAGES[failure.code]) || failure.message || "Something went wrong.");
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
      {error && <p id="auth-error" role="alert" className={styles.error}>{error}</p>}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "One moment…" : mode === "sign-up" ? "Create account" : "Sign in"}
      </button>
    </form>
  );
}
