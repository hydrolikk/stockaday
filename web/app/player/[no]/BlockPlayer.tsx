"use client";

import { useActionState, useState } from "react";
import { blockPlayerAction } from "./actions";
import styles from "./player.module.css";

// "Block this player" under a player's name (SPEC §5.11): what it does, then done. The page then
// shows only that they are blocked, with the way back.
export function BlockPlayer({ playerNo, name }: { playerNo: number; name: string }) {
  const [open, setOpen] = useState(false);
  const [reply, action, pending] = useActionState(blockPlayerAction, { message: "" });
  if (!open) {
    return (
      <p className={styles.reported} data-testid="block-player">
        <button type="button" className={styles.report} onClick={() => setOpen(true)}>Block this player</button>
      </p>
    );
  }
  return (
    <form action={action} className={styles.reportForm} data-testid="block-form">
      <p>Block {name}?</p>
      <p className={styles.reportHint}>
        You no longer see them on the leaderboards, and their invitations do not reach you. If they are
        in your private leaderboard, they are removed and cannot join it again. They are not told.
      </p>
      <input type="hidden" name="player" value={playerNo} />
      <fieldset disabled={pending}>
        <button type="submit" className={styles.reason}>Block</button>
        <button type="button" className={styles.cancel} onClick={() => setOpen(false)}>Cancel</button>
      </fieldset>
      {reply.message && <p role="alert" className={styles.reportError}>{reply.message}</p>}
    </form>
  );
}
