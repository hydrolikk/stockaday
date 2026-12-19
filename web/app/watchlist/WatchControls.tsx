"use client";

import { useOptimistic, useState, useTransition } from "react";
import { SearchBox } from "@/components/SearchBox";
import { type WatchReply, addTickerAction, compareAction, watchAction } from "./actions";
import styles from "./watchlist.module.css";

// The client parts of the watchlist (SPEC §5.12): each control calls a server action, which
// revalidates the page, and shows the action's message when there is one.

function useAction() {
  const [pending, start] = useTransition();
  const [reply, setReply] = useState<WatchReply | null>(null);
  const run = (fn: () => Promise<WatchReply>) => start(async () => setReply(await fn()));
  const message = reply && reply.message ? (
    <span className={reply.ok ? styles.ok : styles.error} role={reply.ok ? "status" : "alert"}>
      {reply.message}
    </span>
  ) : null;
  return { pending, run, message };
}

export function AddStock({ full }: { full: boolean }) {
  const a = useAction();
  return (
    <div className={styles.add}>
      <SearchBox
        label="Add a stock to your watchlist" placeholder={full ? "Your watchlist is full" : "Add a ticker or company"}
        onChoose={(r) => a.run(() => addTickerAction(r.ticker))}
      />
      <p className={styles.reply} aria-live="polite" data-testid="watch-reply">{a.pending ? "Adding…" : a.message}</p>
    </div>
  );
}

export function CompareToggle({ id, ticker, on, disabled }: {
  id: number; ticker: string; on: boolean; disabled: boolean;
}) {
  const a = useAction();
  // Ticks at once; goes back if the action fails (the page reloads with the stored value).
  const [checked, setChecked] = useOptimistic(on);
  return (
    <span className={styles.toggle}>
      <label title={disabled ? "The comparator holds 5 stocks" : undefined}>
        <input
          type="checkbox" checked={checked} disabled={a.pending || disabled}
          aria-label={`Compare ${ticker}`}
          onChange={(e) => {
            const next = e.target.checked;
            a.run(() => { setChecked(next); return compareAction(id, next); });
          }}
        />
        <span aria-hidden="true">Compare</span>
      </label>
      {a.message}
    </span>
  );
}

export function TakeOut({ id, ticker }: { id: number; ticker: string }) {
  const a = useAction();
  return (
    <button
      type="button" className={styles.takeOut} disabled={a.pending}
      aria-label={`Take ${ticker} out of the comparator`} title="Take out of the comparator"
      onClick={() => a.run(() => compareAction(id, false))}
    >
      ×
    </button>
  );
}

export function RemoveStock({ id, ticker }: { id: number; ticker: string }) {
  const a = useAction();
  return (
    <span>
      <button
        type="button" className={styles.remove} disabled={a.pending}
        aria-label={`Remove ${ticker} from your watchlist`}
        onClick={() => a.run(() => watchAction(id, false))}
      >
        Remove
      </button>
      {a.message}
    </span>
  );
}

/** On a stock page: add the stock to the watchlist, or take it off. */
export function WatchButton({ id, watched }: { id: number; watched: boolean }) {
  const a = useAction();
  return (
    <span className={styles.watch}>
      <button
        type="button" className={watched ? styles.watching : styles.watchBtn} disabled={a.pending}
        aria-pressed={watched} data-testid="watch-button"
        onClick={() => a.run(() => watchAction(id, !watched))}
      >
        {watched ? "★ On your watchlist" : "☆ Add to watchlist"}
      </button>
      {a.message && !a.pending && <span className={styles.watchMsg}>{a.message}</span>}
    </span>
  );
}
