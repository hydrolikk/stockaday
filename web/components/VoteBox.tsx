"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { voteOnToday } from "@/app/voteActions";
import { formatDate } from "@/lib/format";
import { HORIZON_LABEL, type Horizon } from "@/lib/voteDates";
import type { Direction, HorizonVote, VoteState } from "@/lib/votes";
import { XP } from "@/lib/xp";
import { LevelUp } from "./LevelUp";
import styles from "./VoteBox.module.css";

// The up-or-down votes on today's pick (SPEC §5.11): one row per horizon (a week, 90 days).
// Signed-in users vote once per row; the row confirms with a short animation and shrinks to one
// line with the crowd's split. Visitors get Register and Log in links instead of the buttons.

const CONFIRM_MS = 1100;

type Phase = "open" | "confirm" | "voted";

function share(v: HorizonVote): string {
  const total = v.up + v.down;
  if (!total) return "";
  const up = Math.round((v.up / total) * 100);
  const lead = up >= 50 ? `${up}% say up` : `${100 - up}% say down`;
  return `${lead} (${total.toLocaleString("en-US")} ${total === 1 ? "vote" : "votes"})`;
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const arrow = (d: Direction) => (d === "up" ? "▲" : "▼");
const word = (d: Direction) => (d === "up" ? "Up" : "Down");

export function VoteBox({ ticker, initial, signedIn }: { ticker: string; initial: VoteState; signedIn: boolean }) {
  const [state, setState] = useState(initial);
  const [phase, setPhase] = useState<Record<number, Phase>>(() =>
    Object.fromEntries(initial.votes.map((v) => [v.horizon, v.myVote ? "voted" : "open"])));
  const [chosen, setChosen] = useState<{ horizon: Horizon; direction: Direction } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLElement>(null);

  // Moves one row to its next phase, easing the box to its new height.
  function move(horizon: Horizon, next: Phase) {
    const el = box.current;
    const from = el?.getBoundingClientRect().height;
    setPhase((p) => ({ ...p, [horizon]: next }));
    if (!el || from === undefined || reducedMotion()) return;
    requestAnimationFrame(() => {
      const to = el.getBoundingClientRect().height;
      if (Math.abs(to - from) > 1) {
        el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 320, easing: "ease-in-out" });
      }
    });
  }

  function vote(horizon: Horizon, direction: Direction) {
    setError(null);
    setChosen({ horizon, direction });
    startTransition(async () => {
      const reply = await voteOnToday(horizon, direction);
      setChosen(null);
      if (!reply.ok) return setError(reply.error);
      setState(reply.state);
      if (reducedMotion()) return move(horizon, "voted");
      setPhase((p) => ({ ...p, [horizon]: "confirm" }));
      setTimeout(() => move(horizon, "voted"), CONFIRM_MS);
    });
  }

  const allVoted = signedIn && state.votes.every((v) => phase[v.horizon] === "voted" && v.myVote);
  const boxState = !signedIn ? "visitor" : !state.open ? "closed" : allVoted ? "voted" : "open";

  return (
    <section
      ref={box} className={`card ${styles.box} ${allVoted ? styles.done : ""}`}
      data-testid="vote-box" data-state={boxState} aria-live="polite"
    >
      {!allVoted && (
        <div className={styles.text}>
          <h2 className={styles.title}>Up or down?</h2>
          <p className={styles.sub}>
            Will {ticker} close higher or lower than it did before today? Call it for a week, for
            90 days, or both. <Link href="/leaderboard">Leaderboard</Link>
          </p>
        </div>
      )}
      {!signedIn ? (
        <div className={styles.actions}>
          <Link href="/auth/sign-up?next=/" className={`${styles.button} ${styles.primary}`}>Register to vote</Link>
          <Link href="/auth/sign-in?next=/" className={styles.button}>Log in</Link>
        </div>
      ) : !state.open ? (
        <p className={styles.sub}>Voting opens in a few minutes.</p>
      ) : (
        <div className={styles.rows}>
          {state.votes.map((v) => {
            const p = phase[v.horizon];
            const label = `In ${HORIZON_LABEL[v.horizon]}`;
            const scored = `Scored after the close on ${formatDate(v.scoredAfter)}`;
            if (p === "voted" && v.myVote) {
              const split = share(v);
              return (
                <div key={v.horizon} className={`${styles.row} ${styles.compact}`} data-testid={`vote-${v.horizon}`} data-state="voted">
                  <span className={`${styles.badge} ${styles[v.myVote]}`} aria-hidden="true">{arrow(v.myVote)}</span>
                  <p className={styles.line}>
                    <span className={styles.muted}>{label}: </span>
                    <strong>You voted {word(v.myVote)}</strong>
                    {split && <span data-testid={`vote-split-${v.horizon}`}> · {split}</span>}
                    <span className={styles.muted}> · {scored}</span>
                  </p>
                </div>
              );
            }
            return (
              <div key={v.horizon} className={styles.row} data-testid={`vote-${v.horizon}`} data-state={p}>
                <div className={styles.rowText}>
                  <p className={styles.rowLabel}>{label}</p>
                  <p className={styles.rowSub}>{scored}</p>
                </div>
                {p === "confirm" && v.myVote ? (
                  <div className={styles.confirm} role="status">
                    <svg className={styles.check} viewBox="0 0 52 52" aria-hidden="true">
                      <circle cx="26" cy="26" r="24" />
                      <path d="M15 27 l8 8 l15 -17" />
                    </svg>
                    <span>Vote counted: {word(v.myVote)}</span>
                    <span className={styles.xp} data-testid="vote-xp">+{XP.vote} XP</span>
                  </div>
                ) : (
                  <div className={styles.actions} role="group" aria-label={`${label}: up or down`}>
                    {(["up", "down"] as const).map((d) => {
                      const picked = chosen?.horizon === v.horizon && chosen.direction === d;
                      return (
                        <button
                          key={d} type="button" disabled={pending} onClick={() => vote(v.horizon, d)}
                          className={`${styles.button} ${styles.vote} ${styles[d]} ${picked ? styles.picked : ""}`}
                        >
                          <span aria-hidden="true">{arrow(d)}</span> {word(d)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {allVoted && <Link href="/leaderboard" className={styles.more}>Leaderboard</Link>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {signedIn && state.xp !== null && <LevelUp xp={state.xp} />}
    </section>
  );
}
