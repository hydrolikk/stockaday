"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useId, useOptimistic, useState, useTransition } from "react";
import { FILTERS, SORTS, type Screen, type SortKey, filterCount, screenHref } from "@/lib/screener";
import styles from "./screener.module.css";

// The screener's filters (SPEC §5.15). Each change goes to the new screen's address, so Back undoes
// it and a screen can be bookmarked. On phones a button folds the filters away, so the stocks come
// first. Without JavaScript it is a plain form with a button, and nothing is folded.
export function ScreenForm({ screen, sectors, summary }: {
  screen: Screen; sectors: string[]; summary: ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shown, show] = useOptimistic(screen); // the choice stays put while its stocks load
  const [open, setOpen] = useState(false); // on phones only
  const box = useId();
  const inUse = filterCount(shown);
  const go = (change: Partial<Screen>) => {
    const next = { ...shown, ...change, page: 1 };
    start(() => {
      show(next);
      router.push(screenHref(next), { scroll: false });
    });
  };

  return (
    <form action="/screener" method="get" className={styles.form} data-pending={pending || undefined} aria-label="Filters" data-testid="screen-form">
      <button type="button" className={`btn ${styles.fold}`} aria-expanded={open} aria-controls={box} onClick={() => setOpen(!open)}>
        Filters{inUse > 0 && <span className="num">{inUse} in use</span>}
      </button>
      <div id={box} className={styles.choices} data-open={open || undefined}>
        <div className={styles.filters}>
          <Select name="sector" label="Sector" value={shown.sector ?? ""} onChange={(v) => go({ sector: v || null })}
            options={[{ value: "", label: "Every sector" }, ...sectors.map((s) => ({ value: s, label: s }))]} />
          {FILTERS.map((f) => (
            <Select
              key={f.key} name={f.key} label={f.label} value={shown.choices[f.key] ?? ""}
              options={[{ value: "", label: f.any }, ...f.options]}
              onChange={(v) => go({ choices: { ...shown.choices, [f.key]: v || undefined } })}
            />
          ))}
        </div>
        <label className={styles.thin}>
          <input type="checkbox" name="thin" value="1" checked={shown.thin} onChange={(e) => go({ thin: e.target.checked })} />
          Include stocks under $2 and barely traded ones
        </label>
      </div>
      <div className={styles.bar}>
        {summary}
        <Select name="sort" label="Sort by" value={shown.sort} options={SORTS} inline onChange={(v) => go({ sort: v as SortKey })} />
      </div>
      <noscript><button type="submit" className={styles.submit}>Show stocks</button></noscript>
    </form>
  );
}

function Select({ name, label, value, options, onChange, inline = false }: {
  name: string; label: string; value: string; options: readonly { value: string; label: string }[];
  onChange: (value: string) => void; inline?: boolean;
}) {
  return (
    <label className={inline ? styles.sort : styles.filter}>
      <span>{label}</span>
      <select name={name} value={value} data-on={(!inline && value !== "") || undefined} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
