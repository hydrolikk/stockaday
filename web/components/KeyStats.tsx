import { formatCompact, formatPrice } from "@/lib/format";
import type { KeyStats as Stats } from "@/lib/stocks";
import styles from "./KeyStats.module.css";

interface Item { label: string; value: string; note?: string; testId?: string }

export function KeyStats({ stats, sector }: { stats: Stats; sector: string | null }) {
  const pending = "Computed from SEC filings (coming in milestone 4)";
  const items: Item[] = [
    { label: "Market cap", value: "—", note: pending },
    { label: "P/E (TTM)", value: "—", note: pending },
    { label: "Volume", value: formatCompact(stats.latestVolume), testId: "stat-volume" },
    { label: "Avg volume (3M)", value: formatCompact(stats.avgVolume3m), testId: "stat-avg-volume" },
    { label: "52-week high", value: formatPrice(stats.high52w), testId: "stat-52w-high" },
    { label: "52-week low", value: formatPrice(stats.low52w), testId: "stat-52w-low" },
    { label: "Sector", value: sector ?? "—", note: sector ? undefined : "From SEC industry codes (milestone 4)" },
  ];
  return (
    <section className="card section" aria-labelledby="stats-title">
      <h2 id="stats-title" className="section-title">Key stats</h2>
      <dl className={styles.grid}>
        {items.map((it) => (
          <div key={it.label} className={styles.item}>
            <dt className={styles.label}>{it.label}</dt>
            <dd className={`num ${styles.value}`} data-testid={it.testId} title={it.note}>
              {it.value}
              {it.note && <span className="visually-hidden"> ({it.note})</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
