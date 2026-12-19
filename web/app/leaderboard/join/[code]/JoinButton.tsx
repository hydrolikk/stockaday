"use client";

import { useActionState } from "react";
import { type BoardReply, joinAction } from "@/app/account/boardActions";
import styles from "../../leaderboard.module.css";

export function JoinButton({ code }: { code: string }) {
  const [reply, action, pending] = useActionState<BoardReply, FormData>(joinAction, { ok: true, message: "" });
  return (
    <form action={action} className={styles.cta}>
      <input type="hidden" name="code" value={code} />
      <button type="submit" className={styles.primary} disabled={pending}>Join this leaderboard</button>
      {reply.message && <p className={styles.joinError} role="alert">{reply.message}</p>}
    </form>
  );
}
