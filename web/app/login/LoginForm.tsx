"use client";

import { useActionState } from "react";
import { login } from "./actions";
import styles from "./login.module.css";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, {});
  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="next" value={next} />
      <label htmlFor="password" className={styles.label}>Password</label>
      <input
        id="password" name="password" type="password" required autoFocus
        autoComplete="current-password" className={styles.input}
        aria-describedby={state.error ? "login-error" : undefined}
      />
      {state.error && <p id="login-error" role="alert" className={styles.error}>{state.error}</p>}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "Checking…" : "Enter"}
      </button>
    </form>
  );
}
