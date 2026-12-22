"use client";

import { useEffect, useState } from "react";
import { AchievementBadge } from "./Achievements";
import styles from "./LevelUp.module.css";

// "Achievement unlocked" once for each achievement this browser has not seen earned (SPEC §5.11).
// The codes seen are kept in this browser only (localStorage); the first visit just records them.

export const ACHIEVEMENTS_KEY = "stockaday.achievements";
const SHOW_MS = 7000;

export function AchievementUnlocked({ earned }: { earned: { code: string; name: string }[] }) {
  const [shown, setShown] = useState<{ code: string; name: string }[]>([]);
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
    const fresh = earned.filter((e) => !seen.includes(e.code));
    if (!fresh.length) return;
    const show = setTimeout(() => setShown(fresh), 0);
    const hide = setTimeout(() => setShown([]), SHOW_MS);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [codes]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!shown.length) return null;
  const names = shown.map((e) => e.name);
  const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return (
    <div className={`${styles.toast} ${styles.upper}`} role="status" data-testid="achievement-unlocked">
      {/* The first one's badge. */}
      <span className={styles.badge}><AchievementBadge code={shown[0].code} size={44} /></span>
      <div>
        <p className={styles.head}>{shown.length === 1 ? "Achievement unlocked!" : `${shown.length} achievements unlocked!`}</p>
        <p className={styles.text}>{text}</p>
      </div>
      <button type="button" className={styles.close} onClick={() => setShown([])} aria-label="Close">×</button>
    </div>
  );
}
