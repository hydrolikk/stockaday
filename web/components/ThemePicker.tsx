"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_THEME, THEMES, THEME_EVENT, THEME_LABELS, THEME_SWATCHES, type Theme, applyTheme,
  currentTheme,
} from "@/lib/theme";
import styles from "./ThemePicker.module.css";

// The color themes (SPEC §5.4): dark (default), light or Miami, chosen in the header's menu.
export function ThemeChoices() {
  // The theme is the <html> attribute, which the <head> script set before React loaded.
  const theme = useSyncExternalStore(subscribe, currentTheme, () => DEFAULT_THEME);
  return (
    <div role="group" aria-label="Color theme" className={styles.group} data-testid="theme-choices">
      {THEMES.map((t) => (
        <button
          key={t} type="button" aria-pressed={t === theme} className={styles.option}
          onClick={() => applyTheme(t)}
        >
          <Swatch theme={t} />
          {THEME_LABELS[t]}
          {t === "dark" && <span className={styles.note}>default</span>}
        </button>
      ))}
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
