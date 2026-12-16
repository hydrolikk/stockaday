"use client";

import { type ReactNode, useState } from "react";
import styles from "./EventLinks.module.css";

// The rest of a year's events, hidden behind a "Show more" link until clicked.
export function ShowMore({ count, children }: { count: number; children: ReactNode }) {
  const [shown, setShown] = useState(false);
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
