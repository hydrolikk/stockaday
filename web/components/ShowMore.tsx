"use client";

import { type ReactNode, useState } from "react";
import styles from "./EventLinks.module.css";

// The rest of a year's events, hidden behind a "Show more" link until clicked. `inline`: the small
// "See more" under a volume spike, which turns into "See less".
export function ShowMore({ count, inline, children }: { count: number; inline?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  if (inline) {
    return (
      <>
        <div hidden={!shown}>{children}</div>
        <button type="button" className={styles.inline} aria-expanded={shown} onClick={() => setShown(!shown)}>
          {shown ? "See less" : <>See more <span className="muted">({count})</span></>}
        </button>
      </>
    );
  }
  return (
    <>
      <div hidden={!shown}>{children}</div>
      {!shown && (
        <button type="button" className={styles.more} onClick={() => setShown(true)}>
          Show more <span className="muted">({count})</span>
        </button>
      )}
    </>
  );
}
