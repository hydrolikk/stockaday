"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./SectionMenu.module.css";
import { useStrip } from "./useStrip";

// The section menu of the stock page (SPEC §5.3) and the Lifestyle page (§5.10): a thin row that
// stays at the top of the screen while the page scrolls under it, with the section being read
// underlined. Once the stock page's vote box has scrolled away, a button at its end leads back to
// it, unless both calls are made. The links are plain anchors, so they work before the page is
// interactive and the Back button returns to where the reader was.

export interface PageSection { id: string; label: string }

/** How far under the menu a section's top may be and still count as the one being read. */
const READING_PX = 80;

export function SectionMenu({ sections }: { sections: PageSection[] }) {
  const nav = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const clicked = useRef<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [backToVote, setBackToVote] = useState(false);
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
      // At the bottom of the page the last sections can't reach the menu: the one clicked, else the last.
      const atEnd = window.scrollY > 0
        && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (atEnd) reading = clicked.current ?? ids.split(" ").at(-1)!;
      else clicked.current = null;
      setCurrent(reading);
      const box = document.getElementById("vote");
      setBackToVote(box !== null && box.dataset.state !== "voted"
        && box.getBoundingClientRect().bottom < height); // behind the menu at the top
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
            onClick={() => { clicked.current = s.id; setCurrent(s.id); }}
            aria-current={s.id === current ? "location" : undefined} data-marked={s.id === current || undefined}
          >
            {s.label}
          </a>
        ))}
      </div>
      {backToVote && (
        <a href="#vote" className={styles.vote} data-testid="back-to-vote">
          <span aria-hidden="true">↑</span> Back to vote
        </a>
      )}
    </nav>
  );
}
