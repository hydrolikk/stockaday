"use client";

import { useRouter } from "next/navigation";
import styles from "./leaderboard.module.css";

// The season picker on the leaderboard (SPEC §5.11): each option is a link to the same tab for
// that season (or Lifetime).

export function SeasonPicker({ value, options }: {
  value: string; options: { value: string; label: string; href: string }[];
}) {
  const router = useRouter();
  return (
    <label className={styles.picker}>
      <span>Season</span>
      <select
        value={value} data-testid="season-picker"
        onChange={(e) => {
          const o = options.find((x) => x.value === e.target.value);
          if (o) router.push(o.href);
        }}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
