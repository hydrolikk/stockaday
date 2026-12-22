"use client";

import { usePathname } from "next/navigation";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { SearchBox } from "./SearchBox";
import styles from "./SiteHeader.module.css";
import { ThemeChoices } from "./ThemePicker";

// The header's menu button (SPEC §5.4): account links and the color theme in a panel under the
// bar. Outside clicks, Escape, a link and a new page close it.
export function HeaderMenu({ children }: { children: ReactNode }) {
  // Open on the page it was opened on: a new page closes it.
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const setOpen = (o: boolean) => setOpenAt(o ? path : null);
  // After a link, the panel stays in the page unseen: the link says when its page has loaded.
  const [leaving, setLeaving] = useState(false);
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
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- setOpen only clears

  const onPanelClick = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest("a")) return;
    setLeaving(true);
    setOpen(false);
  };

  return (
    <div className={styles.menuBox} ref={box}>
      <button
        ref={button} type="button" className={styles.iconButton} onClick={() => setOpen(!open)}
        aria-label="Menu" aria-expanded={open} aria-controls="site-menu" data-testid="menu-button"
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {(open || leaving) && (
        <div hidden={!open} id="site-menu" className={styles.panel} data-testid="site-menu" onClick={onPanelClick}>
          {children}
          <p className={styles.panelLabel}>Theme</p>
          <ThemeChoices />
        </div>
      )}
    </div>
  );
}

// Members' stock search (SPEC §5.3): in the bar on wide screens; on phones a magnifier opens it
// on its own row under the bar.
export function HeaderSearch() {
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  return (
    <>
      <div id="header-search" className={styles.search} data-open={open || undefined} data-testid="header-search">
        {/* Remounted when opened on a phone, so it takes the focus. */}
        <SearchBox key={open ? "open" : "bar"} autoFocus={open} />
      </div>
      <button
        type="button" className={`${styles.iconButton} ${styles.searchButton}`} onClick={() => setOpenAt(open ? null : path)}
        aria-label={open ? "Close search" : "Open search"} aria-expanded={open} aria-controls="header-search"
        data-testid="search-button"
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4.5 4.5" /></>}
        </svg>
      </button>
    </>
  );
}
