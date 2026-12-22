"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./SectionMenu.module.css";
import { useStrip } from "./useStrip";

// The stock page's section menu (SPEC §5.3): a thin row that stays at the top of the screen while
// the page scrolls under it, with the section being read underlined. Once the vote box has scrolled
// away, a button at its end leads back to it. The links are plain anchors, so they work before the
// page is interactive and the Back button returns to where the reader was.

export interface PageSection { id: string; label: string }

/** How far under the menu a section's top may be and still count as the one being read. */
const READING_PX = 80;

export function SectionMenu({ sections }: { sections: PageSection[] }) {
  const nav = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  // null while the vote box is in view (or the page has none).
  const [vote, setVote] = useState<"open" | "voted" | null>(null);
  const ids = sections.map((s) => s.id).join(" ");
  useStrip(strip, current);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const { bottom: line = 0, height = 0 } = nav.current?.getBoundingClientRect() ?? {};
      let reading: string | null = null;
      for (const id of ids.split(" ")) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line + READING_PX) reading = id;
      }
      setCurrent(reading);
      const box = document.getElementById("vote");
      const gone = box !== null && box.getBoundingClientRect().bottom < height; // behind the menu at the top
      setVote(!gone ? null : box.dataset.state === "voted" ? "voted" : "open");
    };
    const soon = () => { frame ||= requestAnimationFrame(read); };
    soon();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, [ids]);

  return (
    <nav ref={nav} className={styles.menu} aria-label="On this page" data-section-menu data-testid="section-menu">
      <div ref={strip} className={styles.sections}>
        {sections.map((s) => (
          <a
            key={s.id} href={`#${s.id}`} className={styles.link}
            aria-current={s.id === current ? "location" : undefined} data-marked={s.id === current || undefined}
          >
            {s.label}
          </a>
        ))}
      </div>
      {vote && (
        <a href="#vote" className={styles.vote} data-testid="back-to-vote">
          <span aria-hidden="true">↑</span> {vote === "voted" ? "Your calls" : "Back to vote"}
        </a>
      )}
    </nav>
  );
}
