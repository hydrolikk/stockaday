"use client";

import { useEffect, useId, useRef } from "react";
import { type ChartEvent, eventType } from "@/lib/events";
import { formatDate, formatEventTime } from "@/lib/format";
import styles from "./EventPopover.module.css";

export interface PopoverState {
  times: string[];                  // chart points behind the dot (merged dots: several)
  weekly: boolean;
  events: ChartEvent[];
  left: number;                     // px within the chart box
  top: number;
}

/** Events behind a dot (SPEC §5.3). A card next to the dot; a bottom sheet below 640 px. */
export function EventPopover({ state, onClose }: { state: PopoverState; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [onClose, state]);

  const n = state.events.length;
  return (
    <>
      <div className={styles.backdrop} aria-hidden="true" />
      <div
        ref={box}
        className={styles.popover}
        style={{ left: state.left, top: state.top }}
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="event-popover"
      >
        <div className={styles.head}>
          <h3 id={titleId} className={styles.title}>
            {state.weekly ? (state.times.length > 1 ? "Weeks ending " : "Week ending ") : ""}
            {formatDate(state.times[0])}
            {state.times.length > 1 && ` – ${formatDate(state.times[state.times.length - 1])}`}
            <span className={styles.count}> · {n} event{n === 1 ? "" : "s"}</span>
          </h3>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <ul className={styles.list}>
          {state.events.map((e) => (
            <li key={e.id} className={styles.item} data-testid="popover-item">
              <div className={styles.meta}>
                <span className={styles.dot} data-kind={e.kind} aria-hidden="true" />
                <span className={styles.type}>{eventType(e)}</span>
                <span className="num">{formatEventTime(e.at)}</span>
              </div>
              <p className={styles.itemTitle}>{e.title}</p>
              <a href={e.url} target="_blank" rel="noopener noreferrer" className={styles.link}>
                Open on {e.source === "SEC EDGAR" ? "SEC.gov" : e.source}
                <span aria-hidden="true"> ↗</span>
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
