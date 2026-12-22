"use client";

import { useActionState } from "react";
import { type NicknameReply, saveNickname } from "./actions";
import styles from "./account.module.css";

// The leaderboard name (SPEC §5.11): shown publicly next to the player's scores.
export function NicknameForm({ nickname, fallback }: { nickname: string | null; fallback: string }) {
  const [reply, action, pending] = useActionState<NicknameReply, FormData>(
    saveNickname, { ok: true, message: "", value: nickname ?? "" },
  );
  return (
    <form action={action} className="open-section" id="leaderboard-name" data-testid="nickname-form">
      <h2 className="section-title"><label htmlFor="nickname">Leaderboard name</label></h2>
      <p className={styles.hint}>
        Shown publicly on the leaderboard. 3 to 20 letters, digits, spaces, - or _. Leave it empty to
        show as {fallback}.
      </p>
      <div className={styles.nicknameRow}>
        <input
          id="nickname" name="nickname" defaultValue={reply.value} key={reply.value} maxLength={20}
          placeholder={fallback} autoComplete="nickname" className={styles.textInput}
        />
        <button type="submit" className={styles.secondary} disabled={pending}>Save</button>
      </div>
      {reply.message && (
        <p className={reply.ok ? styles.saved : styles.formError} role={reply.ok ? "status" : "alert"}>{reply.message}</p>
      )}
    </form>
  );
}
