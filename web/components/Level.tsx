import Link from "next/link";
import { PageLink } from "./PageLink";
import { type Streaks } from "@/lib/votes";
import { ACHIEVEMENT_XP } from "@/lib/achievements";
import { TITLES, XP, formatXp, levelFor, levelStart, SUB_LEVELS } from "@/lib/xp";
import styles from "./Level.module.css";

// Levels and XP (SPEC §5.11): the badge by a player's name, the player's own level card, the
// tier list and how XP is earned.

/** "Lv 17 · Equity Analyst II", small, under a name; a custom title replaces the level's. */
export function LevelBadge({ xp, title }: { xp: number; title?: string | null }) {
  const l = levelFor(xp);
  return (
    <span className={styles.badge} data-testid="level-badge" data-level={l.level}>
      <span className={`${styles.lv} ${styles[`tier${l.titleIndex}`]}`}>Lv {l.level}</span>
      <span className={styles.badgeTitle}>{title || l.name}</span>
    </span>
  );
}

/** A round badge with the first letter of a name, in the color of the player's title. */
export function Avatar({ name, xp }: { name: string; xp: number }) {
  const l = levelFor(xp);
  return (
    <span className={`${styles.big} ${styles.avatar} ${styles[`tier${l.titleIndex}`]}`} aria-hidden="true" data-testid="avatar">
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** One thin line, for the vote box: the level, the way to the next one and the streak of days. */
export function LevelLine({ xp, streak, title }: { xp: number; streak: number; title?: string | null }) {
  const l = levelFor(xp);
  return (
    <PageLink href="/account#level" className={styles.line} data-testid="level-line">
      <span className={`${styles.lv} ${styles[`tier${l.titleIndex}`]}`}>Lv {l.level}</span>
      <span className={styles.lineTitle}>{title || l.name}</span>
      <span className={styles.lineBar} aria-hidden="true"><span style={{ width: `${l.progress * 100}%` }} /></span>
      <span className={styles.lineText}>{l.next === null ? "Top level" : `${formatXp(l.next - l.xp)} to level ${l.level + 1}`}</span>
      {streak > 0 && <span className={styles.lineText} data-testid="level-line-streak">{streak}-day streak</span>}
    </PageLink>
  );
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The player's title, progress to the next level and streaks. */
export function LevelCard({ xp, streaks, rulesHref, title }: {
  xp: number; streaks: Streaks; rulesHref?: string; title?: string | null;
}) {
  const l = levelFor(xp);
  return (
    <div className={styles.card} data-testid="level-card" data-level={l.level}>
      <div className={styles.head}>
        <span className={`${styles.big} ${styles[`tier${l.titleIndex}`]}`} aria-hidden="true">{l.level}</span>
        <div className={styles.headText}>
          <p className={styles.name} data-testid="level-title">{title || l.name}</p>
          <p className={styles.sub}>Level {l.level} · {formatXp(l.xp)}</p>
        </div>
      </div>
      <div
        className={styles.bar} role="progressbar" aria-label="Progress to the next level"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(l.progress * 100)}
      >
        <span style={{ width: `${l.progress * 100}%` }} />
      </div>
      <p className={styles.sub}>
        {l.next === null ? "Top level reached." : `${formatXp(l.next - l.xp)} to level ${l.level + 1}`}
        {rulesHref && <> · <Link href={rulesHref}>Levels and XP</Link></>}
      </p>
      <dl className={styles.streaks}>
        <div><dt>Daily streak</dt><dd data-testid="daily-streak">{days(streaks.daily)}</dd></div>
        <div><dt>Best</dt><dd>{days(streaks.bestDaily)}</dd></div>
        <div><dt>Right in a row</dt><dd data-testid="right-streak">{streaks.right}</dd></div>
        <div><dt>Best</dt><dd>{streaks.bestRight}</dd></div>
      </dl>
    </div>
  );
}

/** The nine titles; with xp, which are reached, current and locked. */
export function TierList({ xp }: { xp: number | null }) {
  const current = xp === null ? -1 : levelFor(xp).titleIndex;
  return (
    <ol className={styles.tiers} data-testid="tier-list">
      {TITLES.map(([title, from], i) => {
        const state = xp === null ? "plain" : i < current ? "done" : i === current ? "current" : "locked";
        return (
          <li key={title} className={styles[state]} data-state={state}>
            <span className={styles.icon} aria-hidden="true">
              {state === "done" ? <Check /> : state === "current" ? <Dot /> : state === "locked" ? <Lock /> : <Ring />}
            </span>
            <span className={styles.tierName}>
              {title}
              <span className={styles.levels}>Lv {i * SUB_LEVELS + 1}–{(i + 1) * SUB_LEVELS}</span>
              {state === "current" && <span className={styles.hidden}> (your title)</span>}
            </span>
            <span className={styles.tierXp}>{formatXp(from)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** How XP is earned, from the values in lib/xp. */
export function XpRules() {
  const ms = Object.entries(XP.milestones).map(([d, x]) => `${d} days: ${x}`).join(", ");
  const rows: [string, string][] = [
    ["Each vote (1 week or 90 days)", `${XP.vote}, right away`],
    ["A 1-week call that was right", `+${XP.right[7]}, once it is scored`],
    ["A 90-day call that was right", `+${XP.right[90]}, once it is scored`],
    ["Right against most of the crowd", `+${XP.contrarian[7]} (1 week), +${XP.contrarian[90]} (90 days)`],
    [`Daily streak, from day ${XP.dailyStreak.from}`, `+${XP.dailyStreak.step} a day, growing to +${XP.dailyStreak.max} a day`],
    ["Daily streak milestones", ms],
    [`1-week calls right in a row, from the ${XP.rightStreak.from}rd`, `+${XP.rightStreak.step} each, growing to +${XP.rightStreak.max}`],
    ["Each achievement, once", `+${ACHIEVEMENT_XP.easy} easy, +${ACHIEVEMENT_XP.medium} medium, +${ACHIEVEMENT_XP.hard} hard, +${ACHIEVEMENT_XP.super} super hard`],
  ];
  return (
    <div data-testid="xp-rules">
      <table className={styles.rules}>
        <tbody>
          {rows.map(([what, xp]) => <tr key={what}><th scope="row">{what}</th><td>{xp}</td></tr>)}
        </tbody>
      </table>
      <p className={styles.fine}>
        A streak of days survives one missed day a week. Flat and void results neither extend nor
        break a run of right calls. Streak and score XP is added each night; an achievement&rsquo;s XP when
        it is earned, or by the next night at the latest. Each title has {SUB_LEVELS}{" "}
        levels, I to V, evenly spread: Market Rookie II starts at {formatXp(levelStart(2))}. XP is just
        for fun: it has no money value and cannot be bought.
      </p>
    </div>
  );
}

const Check = () => (
  <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" /><path d="M6.5 10.5l2.3 2.3 4.7-5" /></svg>
);
const Dot = () => (
  <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" /><circle cx="10" cy="10" r="4.5" className={styles.fill} /></svg>
);
const Ring = () => <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3" className={styles.fill} /></svg>;
const Lock = () => (
  <svg viewBox="0 0 20 20"><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
);
