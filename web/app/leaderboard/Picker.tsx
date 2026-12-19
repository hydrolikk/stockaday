"use client";

import { useRouter } from "next/navigation";
import styles from "./leaderboard.module.css";

// A labelled select on the leaderboard (SPEC §5.11), for the season and the private board: each
// option is a link to the same tab with that choice.

export function Picker({ label, value, options, testId }: {
  label: string; value: string; options: { value: string; label: string; href: string }[]; testId: string;
}) {
  const router = useRouter();
  return (
    <label className={styles.picker}>
      <span>{label}</span>
      <select
        value={value} data-testid={testId}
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
