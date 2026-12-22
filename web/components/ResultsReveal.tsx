"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { markResultsSeen } from "@/app/resultsActions";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import {
  type Reveal, type RevealCall, SHOWN, VERDICT_TEXT, type Verdict, change, drawLine, levelChange, placesUp, tally,
  tallyText, tallyXp, verdict,
} from "@/lib/revealRules";
import { HORIZON_ADJECTIVE } from "@/lib/voteDates";
import { XP, formatXp } from "@/lib/xp";
import { PageLink } from "./PageLink";
import styles from "./ResultsReveal.module.css";

// The results reveal (SPEC §5.11): at the top of the homepage, once, the player's calls scored
// since the last ones they saw. Each line draws the stock's closes from the one before the pick to
// the one that decided it, then says whether the call was right and what it earned; under them
// the XP bar fills and the place on the XP board follows. The page arrives with everything in it:
// the order it appears in is CSS only, and reduced motion shows it all at once.

/** How long the card is on a visible page before its results count as seen. */
const SEEN_AFTER_MS = 3000;

const ONE_MORE: Record<Verdict, string> = {
  right: "it was right", wrong: "it was wrong", flat: "flat, so not counted", void: "no prices, so not counted",
};
const word = (d: "up" | "down") => (d === "up" ? "Up" : "Down");

export function ResultsReveal({ initial, premium }: { initial: Reveal | null; premium: boolean }) {
  // Kept from the first render: once the results are marked as seen, a refresh of the page (the
  // watchlist star does one) brings none, and the card must not vanish while it is being read.
  const [reveal] = useState(initial);
  const [open, setOpen] = useState(true);
  const card = useRef<HTMLElement>(null);
  const marked = useRef(false);
  const through = reveal?.through ?? null;

  useEffect(() => {
    if (!through) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = setTimeout(() => save(through, marked), SEEN_AFTER_MS);
    };
    watch();
    document.addEventListener("visibilitychange", watch);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", watch); };
  }, [through]);

  if (!reveal || !open) return null;
  const { calls } = reveal;
  const shown = calls.slice(0, SHOWN);
  const rest = calls.slice(SHOWN);
  const gained = tallyXp(calls);

  function close() {
    save(reveal!.through, marked);
    const el = card.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setOpen(false);
    const { height } = el.getBoundingClientRect();
    const { marginTop } = getComputedStyle(el);
    el.style.overflow = "hidden";
    el.animate(
      [{ height: `${height}px`, marginTop, opacity: 1 }, { height: 0, marginTop: 0, paddingBlock: 0, opacity: 0 }],
      { duration: 240, easing: "ease-in-out", fill: "forwards" },
    ).onfinish = () => setOpen(false);
  }

  return (
    <section
      ref={card} className={`card ${styles.card}`} aria-labelledby="results-title" data-testid="results"
      style={{ "--rows": shown.length } as CSSProperties}
    >
      <div>
        <h2 id="results-title" className={styles.title}>Your results are in</h2>
        <p className={styles.sub}>
          {calls.length === 1 ? "One of your calls has been scored." : `${calls.length} of your calls have been scored.`}
        </p>
      </div>
      <ul className={styles.calls}>
        {shown.map((c, i) => <Call key={`${c.pickDate}-${c.horizon}`} c={c} i={i} premium={premium} alone={calls.length === 1} />)}
      </ul>
      {rest.length > 0 && (
        <p className={`${styles.rest} ${styles.late}`} data-testid="results-rest">
          {rest.length === 1 ? `And one more: ${ONE_MORE[verdict(rest[0])]}.` : `And ${rest.length} more: ${tallyText(tally(rest))}.`}
        </p>
      )}
      <div className={`${styles.foot} ${styles.late}`}>
        {gained > 0 ? <Earned reveal={reveal} gained={gained} /> : (
          <p className={styles.sub} data-testid="results-none">
            No extra XP this time. The {XP.vote} XP you got for each vote {calls.length === 1 ? "is" : "are"} yours to keep.
          </p>
        )}
        <div className={styles.actions}>
          <PageLink href="/leaderboard#your-calls">See all your calls</PageLink>
          <button type="button" className={styles.button} onClick={close}>Got it</button>
        </div>
      </div>
    </section>
  );
}

/** Tells the account once; if that fails, the results simply show again on the next visit. */
function save(through: string, marked: { current: boolean }) {
  if (marked.current) return;
  marked.current = true;
  markResultsSeen(through).catch(() => { marked.current = false; });
}

/** One call; `alone` leaves its XP to the total under it. */
function Call({ c, i, premium, alone }: { c: RevealCall; i: number; premium: boolean; alone: boolean }) {
  const v = verdict(c);
  const moved = change(c);
  const symbol = c.ticker ?? "Stock";
  return (
    <li className={styles.call} style={{ "--i": i } as CSSProperties} data-testid="results-call" data-verdict={v}>
      <div className={styles.what}>
        <p className={styles.stock}>
          <span className="ticker-symbol">
            {c.ticker && premium ? <PageLink href={`/stock/${encodeURIComponent(c.ticker)}`}>{symbol}</PageLink> : symbol}
          </span>{" "}
          <span className={styles.day}>{formatDate(c.pickDate)}</span>
        </p>
        <p className={styles.said}>Your {HORIZON_ADJECTIVE[c.horizon]} call: <strong>{word(c.direction)}</strong></p>
      </div>
      <Move path={c.path} />
      <div className={styles.move}>
        {moved !== null && c.startClose !== null && c.endClose !== null ? (
          <>
            <p className={`${styles.percent} num`}>{formatPercent(moved)}</p>
            <p className={`${styles.prices} num`}>{formatPrice(c.startClose)} to {formatPrice(c.endClose)}</p>
          </>
        ) : c.outcome === "up" || c.outcome === "down" ? <p className={styles.percent}>Went {c.outcome}</p> : null}
      </div>
      <div className={styles.verdict}>
        <p className={styles.result}><Mark v={v} /> {VERDICT_TEXT[v]}</p>
        {c.xp > 0 && !alone && <p className={`${styles.xp} num`}>+{c.xp} XP</p>}
        {(c.contrarian > 0 || c.streak > 0) && (
          <p className={styles.extra}>
            {[c.contrarian > 0 && `+${c.contrarian} against the crowd`, c.streak > 0 && `+${c.streak} right in a row`]
              .filter(Boolean).join(", ")}
          </p>
        )}
      </div>
    </li>
  );
}

/** The stock's closes over the call, drawn from the left; the dashes are where it started. */
function Move({ path }: { path: number[] }) {
  const line = drawLine(path);
  if (!line) return <div className={styles.line} aria-hidden="true" />;
  const end = path[path.length - 1];
  const tone = end > 0 ? styles.up : end < 0 ? styles.down : styles.flat;
  return (
    <div className={`${styles.line} ${tone}`} aria-hidden="true" data-testid="results-line">
      <span className={styles.start} style={{ top: `${line.zero}%` }} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d={line.d} /></svg>
      <span className={styles.dot} style={{ top: `${line.end}%` }} />
    </div>
  );
}

function Mark({ v }: { v: Verdict }) {
  return (
    <svg className={`${styles.mark} ${v === "right" ? styles.markRight : ""}`} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" />
      {v === "right" ? <path d="M7 12.5l3.4 3.4L17 9" /> : v === "wrong" ? <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" /> : <path d="M7.5 12h9" />}
    </svg>
  );
}

/** What the calls earned: the XP, the level bar filling from where it was, and the place gained. */
function Earned({ reveal, gained }: { reveal: Reveal; gained: number }) {
  const { before, after, up } = levelChange(reveal.xp, gained);
  const t = tally(reveal.calls);
  const scored = t.right + t.wrong;
  const places = placesUp(reveal.rank);
  const bar = { "--from": `${before.progress * 100}%`, "--to": `${after.progress * 100}%` } as CSSProperties;
  return (
    <div className={styles.earned}>
      <p className={styles.total}>
        <span className={styles.star} aria-hidden="true">★</span>
        <span className="num" data-testid="results-xp">+{gained} XP</span>
        {scored > 1 && <span className={styles.score}>{t.right} of {scored} right</span>}
      </p>
      <div
        className={styles.bar} style={bar} role="progressbar" aria-label="Progress to the next level"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(after.progress * 100)}
      >
        <span className={up ? styles.fillUp : styles.fill} />
      </div>
      <p className={styles.level} data-testid="results-level">
        <span>{up ? <><strong>Level up!</strong> You are now {after.name}.</> : <>Level {after.level}, {after.name}</>}</span>
        <span className="num">{after.next === null ? "Top level" : `${formatXp(after.next - after.xp)} to level ${after.level + 1}`}</span>
      </p>
      {reveal.rank && (
        <p className={styles.rank} data-testid="results-rank">
          {places > 0 && (
            <span className={styles.places}>
              <span aria-hidden="true">▲</span> Up {places} {places === 1 ? "place" : "places"} since {formatDate(reveal.rank.since)}
            </span>
          )}
          <PageLink href="/leaderboard?h=xp&s=all">#{reveal.rank.rank} of {reveal.rank.players.toLocaleString("en-US")} by XP</PageLink>
        </p>
      )}
    </div>
  );
}
