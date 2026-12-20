"use client";

import { type ReactNode, useActionState } from "react";
import type { AdminReply } from "./actions";
import styles from "../admin.module.css";

/** A form for one admin action that shows the action's answer under it. */
export function AdminForm({ action, userId, children, testId }: {
  action: (prev: AdminReply, form: FormData) => Promise<AdminReply>;
  userId: string; children: ReactNode; testId?: string;
}) {
  const [reply, run, pending] = useActionState(action, { ok: true, message: "" });
  return (
    <form action={run} className={styles.userForm} data-testid={testId} aria-busy={pending}>
      <input type="hidden" name="userId" value={userId} />
      <fieldset disabled={pending} className={styles.userFieldset}>{children}</fieldset>
      {reply.message && (
        <p className={reply.ok ? styles.replyOk : styles.replyError} role={reply.ok ? "status" : "alert"}>{reply.message}</p>
      )}
    </form>
  );
}
