"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { type DeleteReply, deleteMyAccount } from "./actions";
import styles from "./account.module.css";
import { SignOutButton } from "./SignOutButton";

const BACK_HERE = "/auth/sign-in?next=%2Faccount%23delete";

// Deleting one's own account (SPEC §5.6): a button, then the email typed to confirm. Someone who
// signed in more than a day ago signs in again first, as Neon Auth asks.
export function DeleteAccount({ email, paying, recent, fake }: {
  email: string; paying: boolean; recent: boolean; fake: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reply, action, pending] = useActionState<DeleteReply, FormData>(deleteMyAccount, { message: "" });
  const again = !recent || reply.again;
  return (
    <section className="open-section" id="delete" aria-labelledby="delete-heading" data-testid="delete-account">
      <h2 id="delete-heading" className="section-title">Delete account</h2>
      <p className={styles.hint}>
        Deletes your account at once and for good: your sign-in, votes, XP, achievements, watchlist,
        linked channels, and the private leaderboards you created, for their members too. This cannot be
        undone. <Link href="/delete-account">What is deleted and what is kept</Link>
      </p>
      {paying && (
        <p className={styles.hint}>
          Your membership ends at once too, and you are not charged again. To use the rest of the
          month first, cancel it under &ldquo;Manage billing&rdquo; and come back when it is over.
        </p>
      )}
      {!open && (
        <button type="button" className={`${styles.danger} ${styles.deleteButton}`} onClick={() => setOpen(true)}>
          Delete my account
        </button>
      )}
      {open && again && (
        <div className={styles.deleteForm}>
          <p role={reply.message ? "alert" : undefined}>
            {reply.message || "To be sure it is you, log in again first. You come back here afterwards."}
          </p>
          <SignOutButton fake={fake} className={styles.secondary} label="Log in again" to={BACK_HERE} />
        </div>
      )}
      {open && !again && (
        <form action={action} className={styles.deleteForm}>
          <label htmlFor="confirm-delete">Type your email address, <strong>{email}</strong>, to confirm</label>
          <div className={styles.nicknameRow}>
            <input
              id="confirm-delete" name="confirm" type="email" required autoFocus autoComplete="off"
              className={styles.textInput} aria-describedby={reply.message ? "delete-error" : undefined}
            />
            <button type="submit" className={styles.danger} disabled={pending}>
              {pending ? "Deleting…" : "Delete for good"}
            </button>
            <button type="button" className={styles.secondary} disabled={pending} onClick={() => setOpen(false)}>
              Keep my account
            </button>
          </div>
          {reply.message && <p id="delete-error" role="alert" className={styles.formError}>{reply.message}</p>}
        </form>
      )}
    </section>
  );
}
