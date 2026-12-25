"use client";

import { useOptimistic, useState, useTransition } from "react";
import { KINDS, type Kind, type Switches } from "@/lib/notificationRules";
import { switchNotices } from "./actions";
import styles from "./notifications.module.css";

/** A switch for each kind of notification; the watchlist's only for members, who have one. */
export function NoticeSwitches({ on, member }: { on: Switches; member: boolean }) {
  const [shown, flip] = useOptimistic(on, (s, [kind, value]: [Kind, boolean]) => ({ ...s, [kind]: value }));
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const change = (kind: Kind, value: boolean) => {
    setError(null);
    start(async () => {
      flip([kind, value]);
      setError(await switchNotices(kind, value).catch(() => "That didn't work. Try again."));
    });
  };
  return (
    <>
      <ul className={styles.switches}>
        {KINDS.filter((k) => member || k.kind !== "watchlist").map((k) => (
          <li key={k.kind}>
            <label className={styles.switch}>
              <input type="checkbox" checked={shown[k.kind]} onChange={(e) => change(k.kind, e.target.checked)} />
              <span><strong>{k.label}</strong><small>{k.hint}</small></span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </>
  );
}
