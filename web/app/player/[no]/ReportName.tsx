"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { type ReportReply, reportNameAction } from "./actions";
import styles from "./player.module.css";

// "Report this name" under a player's name (SPEC §5.11): what is wrong with it, then sent. A visitor
// logs in first and comes back here.
export function ReportName({ playerNo, name, signedIn, reported }: {
  playerNo: number; name: string; signedIn: boolean; reported: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reply, action, pending] = useActionState<ReportReply, FormData>(reportNameAction, { ok: false, message: "" });
  if (!signedIn) {
    return (
      <p className={styles.reported} data-testid="report-name">
        <Link href={`/auth/sign-in?next=${encodeURIComponent(`/player/${playerNo}`)}`} className={styles.report}>Log in to report this name</Link>
      </p>
    );
  }
  if (reported || reply.ok) {
    return <p className={styles.reported} role="status" data-testid="report-name">{reply.message || "You reported this name."}</p>;
  }
  if (!open) {
    return (
      <p className={styles.reported} data-testid="report-name">
        <button type="button" className={styles.report} onClick={() => setOpen(true)}>Report this name</button>
      </p>
    );
  }
  return (
    <form action={action} className={styles.reportForm} data-testid="report-form">
      <p>What is wrong with the name &ldquo;{name}&rdquo;?</p>
      <p className={styles.reportHint}>They are not told who reported it.</p>
      <input type="hidden" name="player" value={playerNo} />
      <input type="hidden" name="name" value={name} />
      <fieldset disabled={pending}>
        <button type="submit" name="reason" value="offensive" className={styles.reason}>It is offensive</button>
        <button type="submit" name="reason" value="impersonation" className={styles.reason}>It pretends to be someone else</button>
        <button type="button" className={styles.cancel} onClick={() => setOpen(false)}>Cancel</button>
      </fieldset>
      {reply.message && <p role="alert" className={styles.reportError}>{reply.message}</p>}
    </form>
  );
}
