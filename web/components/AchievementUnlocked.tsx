"use client";

import { useEffect, useState } from "react";
import styles from "./LevelUp.module.css";

// "Achievement unlocked" once for each achievement this browser has not seen earned (SPEC §5.11).
// The codes seen are kept in this browser only (localStorage); the first visit just records them.

export const ACHIEVEMENTS_KEY = "stockaday.achievements";
const SHOW_MS = 7000;

export function AchievementUnlocked({ earned }: { earned: { code: string; name: string }[] }) {
  const [shown, setShown] = useState<string[]>([]);
  const codes = earned.map((e) => e.code).join(",");

  useEffect(() => {
    let seen: string[] | null = null;
    try {
      const raw = localStorage.getItem(ACHIEVEMENTS_KEY);
      seen = raw === null ? null : (JSON.parse(raw) as string[]);
      localStorage.setItem(ACHIEVEMENTS_KEY, JSON.stringify(codes ? codes.split(",") : []));
    } catch {
      return; // storage off or bad data: no notice
    }
    if (!Array.isArray(seen)) return;
    const fresh = earned.filter((e) => !seen.includes(e.code)).map((e) => e.name);
    if (!fresh.length) return;
    const show = setTimeout(() => setShown(fresh), 0);
    const hide = setTimeout(() => setShown([]), SHOW_MS);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [codes]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!shown.length) return null;
  const text = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
  return (
    <div className={`${styles.toast} ${styles.upper}`} role="status" data-testid="achievement-unlocked">
      <span className={`${styles.star} ${styles.medal}`} aria-hidden="true">◆</span>
      <div>
        <p className={styles.head}>{shown.length === 1 ? "Achievement unlocked!" : `${shown.length} achievements unlocked!`}</p>
        <p className={styles.text}>{text}</p>
      </div>
      <button type="button" className={styles.close} onClick={() => setShown([])} aria-label="Close">×</button>
    </div>
  );
}
