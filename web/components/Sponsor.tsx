import type { SponsorCard } from "@/lib/sponsors";
import styles from "./Sponsor.module.css";

/**
 * A sponsored card (SPEC §5.13): labelled as an affiliate link, opens in a new tab, and marked
 * rel="sponsored". No image or script from the program: our own text and a coloured badge.
 */
export function Sponsor({ card }: { card: SponsorCard | null }) {
  if (!card) return null;
  return (
    <aside className={styles.card} aria-label={`Sponsored: ${card.name}`} data-testid="sponsor" data-sponsor={card.id}>
      <span className={styles.badge} style={{ background: card.color }} aria-hidden="true">{card.initials}</span>
      <div className={styles.body}>
        <p className={styles.tag}>Sponsored · affiliate link</p>
        <p className={styles.title}>{card.title}</p>
        <p className={styles.text}>{card.text}</p>
      </div>
      <a className={styles.cta} href={card.url} target="_blank" rel="sponsored noopener">
        {card.cta} <span aria-hidden="true">↗</span>
      </a>
    </aside>
  );
}
