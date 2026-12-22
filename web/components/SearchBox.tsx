"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useId, useState, useTransition } from "react";
import type { SearchResult } from "@/lib/search";
import { useLoadingPage } from "./pageLoad";
import styles from "./SearchBox.module.css";

type Status = "idle" | "loading" | "done" | "error";

const DEBOUNCE_MS = 200;

/**
 * Stock search (SPEC §5.3): an ARIA combobox that queries /api/search 200 ms after typing
 * stops. Arrow keys move through the results; Enter opens one; Escape closes the list.
 */
export function SearchBox({ label = "Search stocks", autoFocus = false, placeholder = "Ticker or company", onChoose }: {
  label?: string; autoFocus?: boolean; placeholder?: string;
  /** Called with the chosen stock in place of opening its page (the watchlist adds it). */
  onChoose?: (r: SearchResult) => void;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const router = useRouter();
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<{ q: string; results: SearchResult[] } | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [going, startGoing] = useTransition();
  const [chosen, setChosen] = useState<string | null>(null);
  useLoadingPage(going ? chosen : null);

  const query = q.trim();
  useEffect(() => {
    if (!query) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`search failed: ${res.status}`);
        const data = (await res.json()) as { results: SearchResult[] };
        setAnswer({ q: query, results: data.results });
        setActive(0);
        setStatus("done");
      } catch {
        if (!ctrl.signal.aborted) setStatus("error");
      }
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query]);

  const results = query && answer ? answer.results : [];
  const fresh = answer?.q === query;
  const showList = open && query !== "" && (results.length > 0 || status === "error" || (status === "done" && fresh));
  const current = showList && results.length ? Math.min(active, results.length - 1) : -1;

  function choose(r: SearchResult) {
    setOpen(false);
    setQ("");
    setAnswer(null);
    if (onChoose) onChoose(r);
    else {
      setChosen(r.href);
      startGoing(() => router.push(r.href));
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (Math.min(a, results.length - 1) + step + results.length) % results.length);
    } else if (e.key === "Enter") {
      if (current >= 0) { e.preventDefault(); choose(results[current]); }
    } else if (e.key === "Escape") {
      if (showList) setOpen(false);
      else setQ("");
    }
  }

  return (
    <div className={styles.box} role="search">
      <label htmlFor={id} className="visually-hidden">{label}</label>
      <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="m10.5 10.5 3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        id={id}
        className={styles.input}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={current >= 0 ? `${id}-opt-${current}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <div className={styles.popup} hidden={!showList} data-testid="search-popup">
        <ul id={listId} role="listbox" aria-label="Matching stocks" className={styles.list}>
          {results.map((r, i) => (
            <li
              key={r.href}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === current}
              className={styles.option}
              data-testid="search-option"
              onMouseDown={(e) => e.preventDefault()} // keep focus in the input
              onMouseMove={() => setActive(i)}
              onClick={() => choose(r)}
            >
              <span className={`num ${styles.ticker}`}>{r.ticker}</span>
              <span className={styles.name}>{r.name}</span>
              {!r.active && <span className={styles.badge}>Delisted</span>}
            </li>
          ))}
        </ul>
        {status === "error" && <p className={styles.message}>Search isn’t available right now.</p>}
        {status !== "error" && fresh && !results.length && (
          <p className={styles.message}>No NYSE stock matches “{query}”.</p>
        )}
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {showList && fresh ? `${results.length} ${results.length === 1 ? "result" : "results"}` : ""}
      </p>
    </div>
  );
}
