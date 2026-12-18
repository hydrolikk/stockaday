"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_THEME, THEMES, THEME_EVENT, THEME_LABELS, THEME_SWATCHES, type Theme, applyTheme,
  currentTheme,
} from "@/lib/theme";
import styles from "./ThemePicker.module.css";

// The color theme button in the header (SPEC §5.4): dark (default), light or Miami.
export function ThemePicker() {
  const [open, setOpen] = useState(false);
  // The theme is the <html> attribute, which the <head> script set before React loaded.
  const theme = useSyncExternalStore(subscribe, currentTheme, () => DEFAULT_THEME);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(t: Theme) {
    applyTheme(t);
    setOpen(false);
    button.current?.focus();
  }

  return (
    <div className={styles.box} ref={box}>
      <button
        ref={button} type="button" className={styles.button} onClick={() => setOpen((o) => !o)}
        aria-haspopup="true" aria-expanded={open} aria-controls="theme-menu"
        aria-label={`Color theme: ${THEME_LABELS[theme]}`} data-testid="theme-button"
      >
        <Swatch theme={theme} />
        <span className={styles.label} data-theme-label>{THEME_LABELS[theme]}</span>
      </button>
      {open && (
        <div id="theme-menu" role="group" aria-label="Color theme" className={styles.menu}>
          {THEMES.map((t) => (
            <button
              key={t} type="button" aria-pressed={t === theme} className={styles.option}
              onClick={() => pick(t)}
            >
              <Swatch theme={t} />
              {THEME_LABELS[t]}
              {t === "dark" && <span className={styles.note}>default</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
}

function Swatch({ theme }: { theme: Theme }) {
  const [surface, accent] = THEME_SWATCHES[theme];
  return (
    <span className={styles.swatch} aria-hidden="true"
      style={{ background: `linear-gradient(135deg, ${surface} 0 50%, ${accent} 50% 100%)` }} />
  );
}
