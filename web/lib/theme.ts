// Color themes (SPEC §5.4). The choice lives in this browser only (localStorage), never on the
// server, so pages stay cacheable; a small script in <head> applies it before the first paint.

export const THEMES = ["dark", "light", "miami"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "dark";
export const THEME_KEY = "stockaday.theme";
/** Fired on window when the theme changes, so canvas charts can repaint. */
export const THEME_EVENT = "stockaday:theme";

export const THEME_LABELS: Record<Theme, string> = { dark: "Dark", light: "Light", miami: "Miami" };
/** Browser toolbar color (theme-color meta) per theme: each theme's card surface. */
export const THEME_COLORS: Record<Theme, string> = { dark: "#191919", light: "#ffffff", miami: "#262624" };
/** Two swatches per theme for the picker: surface and accent. */
export const THEME_SWATCHES: Record<Theme, [string, string]> = {
  dark: ["#191919", "#6aabf1"], light: ["#ffffff", "#1b64be"], miami: ["#ff4d66", "#ffd400"],
};

export function isTheme(v: unknown): v is Theme {
  return typeof v === "string" && (THEMES as readonly string[]).includes(v);
}

/** Inline script for <head>: applies the saved theme before anything is drawn. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});`
  + `var c=${JSON.stringify(THEME_COLORS)};if(!Object.prototype.hasOwnProperty.call(c,t))t=${JSON.stringify(DEFAULT_THEME)};`
  + `document.documentElement.dataset.theme=t;`
  + `var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",c[t]);`
  + `}catch(e){}})();`;

/** Applies a theme now and remembers it (client only). */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private mode or storage off: the choice lasts for this page only.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function currentTheme(): Theme {
  const t = typeof document === "undefined" ? undefined : document.documentElement.dataset.theme;
  return isTheme(t) ? t : DEFAULT_THEME;
}
