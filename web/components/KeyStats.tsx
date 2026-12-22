import { isDemo } from "@/lib/demo";
import { formatCompact, formatPrice } from "@/lib/format";
import { type Fundamentals, fundamentalsCells } from "@/lib/fundamentals";
import { sectorCells } from "@/lib/sectors";
import type { Classification, KeyStats as Stats } from "@/lib/stocks";
import styles from "./KeyStats.module.css";

interface Item {
  label: string; value: string; note?: string; reason?: string; stale?: boolean; testId?: string;
}

export function KeyStats({ stats, fundamentals, sector, classification }: {
  stats: Stats; fundamentals: Fundamentals | null; sector: string | null;
  classification: Classification;
}) {
  const f = fundamentalsCells(fundamentals);
  const s = sectorCells(sector, classification);
  const items: Item[] = [
    { label: "Market cap", ...f.marketCap, testId: "stat-market-cap" },
    { label: "P/E (TTM)", ...f.pe, testId: "stat-pe" },
    { label: "Volume", value: formatCompact(stats.latestVolume), testId: "stat-volume" },
    { label: "Avg volume (3M)", value: formatCompact(stats.avgVolume3m), testId: "stat-avg-volume" },
    { label: "52-week high", value: formatPrice(stats.high52w), testId: "stat-52w-high" },
    { label: "52-week low", value: formatPrice(stats.low52w), testId: "stat-52w-low" },
    { label: "Sector (SEC)", ...s.sec, testId: "stat-sector" },
    { label: "Sector (Yahoo)", ...s.yahoo, testId: "stat-sector-yahoo" },
  ].filter((it) => !(isDemo() && it.testId === "stat-sector-yahoo"));
  return (
    <section className="open-section" aria-labelledby="stats-title">
      <h2 id="stats-title" className="section-title">Key stats</h2>
      <dl className={styles.grid}>
        {items.map((it) => (
          <div key={it.label} className={styles.item}>
            <dt className={styles.label}>{it.label}</dt>
            <dd className={styles.value} title={it.note}>
              <span className="num" data-testid={it.testId}>{it.value}</span>
              {it.stale && (
                <span className={styles.badge} data-testid={`${it.testId}-stale`}>stale</span>
              )}
              {it.reason && (
                <span className={styles.reason} data-testid={`${it.testId}-reason`} aria-hidden="true">
                  {it.reason}
                </span>
              )}
              {it.note && <span className="visually-hidden"> ({it.note})</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
