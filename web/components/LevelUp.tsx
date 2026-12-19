"use client";

import { useEffect, useState } from "react";
import { levelFor } from "@/lib/xp";
import styles from "./LevelUp.module.css";

// A short "Level up!" notice when the player's level is higher than the last one this browser saw
// (SPEC §5.11): after a vote, or after the nightly job adds XP. The last level seen is kept in
// this browser only (localStorage); the first visit just records it.

export const LEVEL_KEY = "stockaday.level";
const SHOW_MS = 6000;

export function LevelUp({ xp }: { xp: number }) {
  const [shown, setShown] = useState<string | null>(null);
  const level = levelFor(xp);

  useEffect(() => {
    let seen: number | null = null;
    try {
      const raw = localStorage.getItem(LEVEL_KEY);
      seen = raw === null ? null : Number(raw);
      localStorage.setItem(LEVEL_KEY, String(level.level));
    } catch {
      return; // storage off: no notice
    }
    if (seen === null || !Number.isFinite(seen) || level.level <= seen) return;
    // Shown once a level is newly reached; the timer clears it.
    const show = setTimeout(() => setShown(level.name), 0);
    const hide = setTimeout(() => setShown(null), SHOW_MS);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [level.level, level.name]);

  if (!shown) return null;
  return (
    <div className={styles.toast} role="status" data-testid="level-up">
      <span className={styles.star} aria-hidden="true">★</span>
      <div>
        <p className={styles.head}>Level up!</p>
        <p className={styles.text}>You are now {shown}.</p>
      </div>
      <button type="button" className={styles.close} onClick={() => setShown(null)} aria-label="Close">×</button>
    </div>
  );
}
