"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { voteOnToday } from "@/app/voteActions";
import { formatDate } from "@/lib/format";
import type { Direction, VoteState } from "@/lib/votes";
import styles from "./VoteBox.module.css";

// The up-or-down vote on today's pick (SPEC §5.11). Signed-in users vote once; the box then
// confirms with a short animation and shrinks to one line with the crowd's split. Visitors get
// Register and Log in links instead of the buttons.

const CONFIRM_MS = 1100;

type Phase = "open" | "confirm" | "voted";

function share(state: VoteState): string {
  const total = state.up + state.down;
  if (!total) return "";
  const up = Math.round((state.up / total) * 100);
  const lead = up >= 50 ? `${up}% say up` : `${100 - up}% say down`;
  return `${lead} (${total.toLocaleString("en-US")} ${total === 1 ? "vote" : "votes"})`;
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function VoteBox({ ticker, initial, signedIn }: { ticker: string; initial: VoteState; signedIn: boolean }) {
  const [state, setState] = useState(initial);
  const [phase, setPhase] = useState<Phase>(initial.myVote ? "voted" : "open");
  const [chosen, setChosen] = useState<Direction | null>(initial.myVote);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLElement>(null);

  // Shrinks (or grows) the box smoothly to its next content's height.
  function resizeTo(next: Phase) {
    const el = box.current;
    if (!el || reducedMotion()) return setPhase(next);
    const from = el.getBoundingClientRect().height;
    setPhase(next);
    requestAnimationFrame(() => {
      const to = el.getBoundingClientRect().height;
      el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 320, easing: "ease-in-out" });
    });
  }

  function vote(direction: Direction) {
    setError(null);
    setChosen(direction);
    startTransition(async () => {
      const reply = await voteOnToday(direction);
      if (!reply.ok) {
        setChosen(null);
        setError(reply.error);
        return;
      }
      setState(reply.state);
      setChosen(reply.state.myVote);
      if (reducedMotion()) return setPhase("voted");
      setPhase("confirm");
      setTimeout(() => resizeTo("voted"), CONFIRM_MS);
    });
  }

  const scored = formatDate(state.scoredAfter);
  const visitor = !signedIn;
  const dataState = visitor ? "visitor" : !state.open && phase === "open" ? "closed" : phase;

  if (phase === "voted" && chosen) {
    const split = share(state);
    return (
      <section ref={box} className={`card ${styles.box} ${styles.compact}`} data-testid="vote-box" data-state="voted" aria-live="polite">
        <span className={`${styles.badge} ${styles[chosen]}`} aria-hidden="true">{chosen === "up" ? "▲" : "▼"}</span>
        <p className={styles.line}>
          <strong>You voted {chosen === "up" ? "Up" : "Down"}</strong>
          {split && <span data-testid="vote-split"> · {split}</span>}
          <span className={styles.muted}> · Scored after the close on {scored}</span>
        </p>
        <Link href="/leaderboard" className={styles.more}>Leaderboard</Link>
      </section>
    );
  }

  return (
    <section ref={box} className={`card ${styles.box}`} data-testid="vote-box" data-state={dataState} aria-live="polite">
      <div className={styles.text}>
        <h2 className={styles.title}>Up or down in a week?</h2>
        <p className={styles.sub}>
          Will {ticker} close higher or lower a week from now? Scored after the close on {scored},
          against the close before today. <Link href="/leaderboard">Leaderboard</Link>
        </p>
      </div>
      {visitor ? (
        <div className={styles.actions}>
          <Link href="/auth/sign-up?next=/" className={`${styles.button} ${styles.primary}`}>Register to vote</Link>
          <Link href="/auth/sign-in?next=/" className={styles.button}>Log in</Link>
        </div>
      ) : !state.open ? (
        <p className={styles.sub}>Voting opens in a few minutes.</p>
      ) : phase === "confirm" ? (
        <div className={styles.confirm} role="status">
          <svg className={styles.check} viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r="24" />
            <path d="M15 27 l8 8 l15 -17" />
          </svg>
          <span>Vote counted: {chosen === "up" ? "Up" : "Down"}</span>
        </div>
      ) : (
        <div className={styles.actions}>
          {(["up", "down"] as const).map((d) => (
            <button
              key={d} type="button" disabled={pending} onClick={() => vote(d)}
              className={`${styles.button} ${styles.vote} ${styles[d]} ${pending && chosen === d ? styles.picked : ""}`}
            >
              <span aria-hidden="true">{d === "up" ? "▲" : "▼"}</span> {d === "up" ? "Up" : "Down"}
            </button>
          ))}
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  );
}
