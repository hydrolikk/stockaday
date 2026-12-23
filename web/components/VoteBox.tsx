"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState, useTransition } from "react";
import { voteOnToday } from "@/app/voteActions";
import { formatDate, formatDay, formatPrice } from "@/lib/format";
import {
  HORIZON_ADJECTIVE, type Horizon, crowdSplit, formatTimeLeft, voteClosesAt, whyScoredOn,
} from "@/lib/voteDates";
import type { Direction, HorizonVote, VoteState } from "@/lib/votes";
import { XP } from "@/lib/xp";
import { LevelLine } from "./Level";
import { LevelUp } from "./LevelUp";
import { PageLink } from "./PageLink";
import styles from "./VoteBox.module.css";

// The up-or-down votes on today's pick (SPEC §5.11): a panel per horizon (a week, 90 days), side by
// side on wide screens. Before a vote: the two closes it compares, the time left to vote, the XP on
// offer and big Up / Down buttons. A vote confirms with a check mark, then its panel is only the call,
// the XP earned and still to win, and the crowd's split as a bar with the player's side marked. The player's level and
// streak are one line at the foot. Visitors get Register and Log in links instead of the buttons.

const CONFIRM_MS = 1100;

type Phase = "open" | "confirm" | "voted";

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const arrow = (d: Direction) => (d === "up" ? "▲" : "▼");
const word = (d: Direction) => (d === "up" ? "Up" : "Down");

/** The clock for the countdown: the server's reading first (so the page hydrates as rendered). */
function useNow(start: number): number {
  const [now, setNow] = useState(start);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, 15_000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, []);
  return now;
}

/** The crowd's split for one horizon, with the player's side marked. Shown only after voting. */
function CrowdBar({ vote }: { vote: HorizonVote }) {
  const split = crowdSplit(vote.up, vote.down);
  if (!split || !vote.myVote) return null;
  const votes = `${split.total.toLocaleString("en-US")} ${split.total === 1 ? "vote" : "votes"}`;
  // The marker sits under the middle of the player's side, kept clear of the ends.
  const middle = vote.myVote === "up" ? split.up / 2 : split.up + split.down / 2;
  const marker = Math.min(90, Math.max(10, middle));
  return (
    <div
      className={styles.crowd} data-testid={`vote-split-${vote.horizon}`} role="img"
      aria-label={`The crowd: ${split.up}% say up, ${split.down}% say down, ${votes}. You said ${vote.myVote}.`}
    >
      <div className={styles.crowdLabels} aria-hidden="true">
        <span><i className={styles.upMark}>▲</i> {split.up}% Up</span>
        <span className={styles.muted}>{votes}</span>
        <span>{split.down}% Down <i className={styles.downMark}>▼</i></span>
      </div>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.bar} style={{ "--up": `${split.up}%` } as CSSProperties}>
          {split.up > 0 && <span className={styles.barUp} />}
          {split.down > 0 && <span className={styles.barDown} />}
        </div>
        <span className={styles.you} style={{ left: `${marker}%` }}>You</span>
      </div>
    </div>
  );
}

/** The two closes a call compares, with why the second falls on that day behind a click. */
function Window({ vote }: { vote: HorizonVote }) {
  return (
    <div className={styles.panelSub} data-testid={`vote-window-${vote.horizon}`}>
      From the close on <span className={styles.nowrap}>{formatDate(vote.startsFrom)}</span> to the close
      on <span className={styles.nowrap}>{formatDate(vote.scoredAfter)}</span>.
      <details className={styles.why}>
        <summary>Why this date?</summary>
        <p>{whyScoredOn(vote.startsFrom, vote.scoredAfter, vote.horizon, formatDate)}</p>
      </details>
    </div>
  );
}

export function VoteBox({ ticker, initial, signedIn, reference, announced, title }: {
  ticker: string; initial: VoteState; signedIn: boolean; reference: { date: string; close: number } | null;
  announced?: number; // the level the results reveal above it already announces
  title?: string | null; // a custom title an admin gave the player, in place of the level's
}) {
  const [state, setState] = useState(initial);
  const [phase, setPhase] = useState<Record<number, Phase>>(() =>
    Object.fromEntries(initial.votes.map((v) => [v.horizon, v.myVote ? "voted" : "open"])));
  const [chosen, setChosen] = useState<{ horizon: Horizon; direction: Direction } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLElement>(null);
  const timeLeft = formatTimeLeft(voteClosesAt(state.pickDate) - useNow(initial.asOf));
  const ended = timeLeft === null;

  // Moves one panel to its next phase, easing the box to its new height.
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
      const reply = await voteOnToday(state.pickDate, horizon, direction);
      setChosen(null);
      if (!reply.ok) return setError(reply.error);
      setState(reply.state);
      if (reducedMotion()) return move(horizon, "voted");
      setPhase((p) => ({ ...p, [horizon]: "confirm" }));
      setTimeout(() => move(horizon, "voted"), CONFIRM_MS);
    });
  }

  const allVoted = signedIn && state.votes.every((v) => phase[v.horizon] === "voted" && v.myVote);
  const boxState = !signedIn ? "visitor" : !state.open ? "closed" : allVoted ? "voted" : ended ? "ended" : "open";
  const price = reference && <strong className="num">{formatPrice(reference.close)}</strong>;

  return (
    <section
      ref={box} id="vote" className={`card ${styles.box}`}
      data-testid="vote-box" data-state={boxState} aria-live="polite"
    >
      <div className={`${styles.head} ${allVoted ? styles.headVoted : ""}`}>
        <div className={styles.headText}>
          <h2 className={styles.title}>{allVoted ? `Your calls on ${ticker}` : "Up or down?"}</h2>
          <p className={styles.sub} data-testid="vote-reference">
            {!reference ? (
              <>Will {ticker} close higher or lower than it did before today?</>
            ) : allVoted ? (
              <>Scored against its close of {price} on {formatDay(reference.date)}.</>
            ) : (
              <>Will {ticker} close above or below {price}, its close on {formatDate(reference.date)}?</>
            )}
          </p>
        </div>
        {allVoted ? (
          <PageLink href="/leaderboard#your-calls" className={styles.more}>View my calls</PageLink>
        ) : state.open && (
          <span className={`${styles.clock} ${ended ? styles.clockEnded : ""}`} data-testid="vote-closes">
            {ended ? "Voting closed" : <>Closes in <span className="num">{timeLeft}</span></>}
          </span>
        )}
      </div>

      {!signedIn ? (
        <>
          <p className={styles.pitch}>
            Two calls a day, one for a week and one for 90 days: +{XP.vote} XP each, and up
            to +{XP.right[90]} more when you are right.
          </p>
          <div className={styles.actions}>
            <Link href="/auth/sign-up?next=/" className={`${styles.button} ${styles.primary}`}>Register to vote</Link>
            <Link href="/auth/sign-in?next=/" className={styles.button}>Log in</Link>
          </div>
        </>
      ) : !state.open ? (
        <p className={styles.pitch}>Voting opens in a few minutes.</p>
      ) : (
        <div className={styles.panels}>
          {state.votes.map((v) => {
            const p = phase[v.horizon];
            const label = `${HORIZON_ADJECTIVE[v.horizon]} call`;
            if (p === "voted" && v.myVote) {
              return (
                <div key={v.horizon} className={`${styles.panel} ${styles.voted}`} data-testid={`vote-${v.horizon}`} data-state="voted">
                  <div className={styles.result}>
                    <div>
                      <h3 className={styles.horizon}>{label}</h3>
                      <p className={styles.call}>
                        <span className={`${styles.badge} ${styles[v.myVote]}`} aria-hidden="true">{arrow(v.myVote)}</span>
                        <span>You said <strong>{word(v.myVote)}</strong></span>
                      </p>
                    </div>
                    <div className={styles.gains}>
                      <span className={styles.earned} data-testid={`vote-earned-${v.horizon}`}>+{XP.vote} XP</span>
                      <span className={styles.ifRight}>+{XP.right[v.horizon]} if right</span>
                    </div>
                  </div>
                  <CrowdBar vote={v} />
                </div>
              );
            }
            return (
              <div key={v.horizon} className={styles.panel} data-testid={`vote-${v.horizon}`} data-state={p}>
                <div className={styles.panelHead}>
                  <h3 className={styles.horizon}>{label}</h3>
                  <span className={styles.reward} data-testid={`vote-reward-${v.horizon}`}>
                    +{XP.vote} XP · +{XP.right[v.horizon]} if right
                  </span>
                </div>
                <Window vote={v} />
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
                  <div className={styles.buttons} role="group" aria-label={`${label}: up or down`}>
                    {(["up", "down"] as const).map((d) => {
                      const picked = chosen?.horizon === v.horizon && chosen.direction === d;
                      return (
                        <button
                          key={d} type="button" disabled={pending || ended} onClick={() => vote(v.horizon, d)}
                          className={`${styles.vote} ${styles[d]} ${picked ? styles.picked : ""}`}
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
      {signedIn && state.open && ended && !allVoted && (
        <p className={styles.pitch} data-testid="vote-ended">
          Voting on this pick has closed. <Link href="/">Load today&apos;s stock</Link>
        </p>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {signedIn && state.xp !== null && <LevelLine xp={state.xp} streak={state.streak ?? 0} title={title} />}
      {signedIn && state.xp !== null && <LevelUp xp={state.xp} announced={announced} />}
    </section>
  );
}
