"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CHART_TYPES, CHART_TYPE_HELP, CHART_TYPE_LABELS, type ChartType } from "@/lib/chartTypes";
import styles from "./PriceChart.module.css";
import { useSegmentThumb } from "./segmentThumb";

// Chart views (SPEC §5.3). On wide screens: a segmented control (a track whose thumb slides to
// the chosen view). On phones: one button with the current view that opens the same group as a
// small menu, so the controls take one row.
export function ChartTypePicker({ value, onChange }: { value: ChartType; onChange: (t: ChartType) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const group = useSegmentThumb<HTMLDivElement>(value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); toggle.current?.focus(); }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className={styles.typeBox} data-open={open || undefined}>
      <button
        ref={toggle}
        type="button"
        className={`${styles.range} ${styles.typeToggle}`}
        aria-label={`Chart type: ${CHART_TYPE_LABELS[value]}`}
        aria-expanded={open}
        aria-controls={menuId}
        data-testid="chart-type-toggle"
        onClick={() => setOpen((o) => !o)}
      >
        {CHART_TYPE_LABELS[value]} <span aria-hidden="true" className={styles.caret}>▾</span>
      </button>
      <div ref={group} id={menuId} role="group" aria-label="Chart type" className={`${styles.ranges} ${styles.types}`} data-testid="chart-types">
        <span className={styles.thumb} aria-hidden="true" />
        {CHART_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={styles.range}
            aria-pressed={t === value}
            title={CHART_TYPE_HELP[t]}
            onClick={() => { onChange(t); setOpen(false); }}
          >
            {CHART_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
    </div>
  );
}
