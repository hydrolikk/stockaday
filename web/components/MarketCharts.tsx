// The market page's charts (SPEC §5.14): breadth over the last year. Inline SVG with a native
// tooltip on every session; identity is carried by the legend and line style, not color alone.
import { formatDate } from "@/lib/format";
import { type BreadthRow, share } from "@/lib/market";
import styles from "./Market.module.css";

const W = 640, L = 36, R = 10, T = 10, B = 24;

function monthLabels(rows: BreadthRow[]) {
  const out: { i: number; label: string }[] = [];
  rows.forEach((r, i) => {
    if (i > 0 && r.date.slice(0, 7) !== rows[i - 1].date.slice(0, 7)) {
      out.push({ i, label: formatDate(r.date).split(" ")[1] });
    }
  });
  return out.filter((_, k) => k % 2 === 0);
}

/** The share of stocks above their 200- and 50-day averages, session by session. */
export function BreadthChart({ rows }: { rows: BreadthRow[] }) {
  const H = 220;
  const n = rows.length;
  const X = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - v) * (H - T - B);
  const path = (f: (r: BreadthRow) => number | null) => {
    let d = "";
    let pen = false;
    rows.forEach((r, i) => {
      const v = f(r);
      if (v == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const a200 = (r: BreadthRow) => share(r.above200, r.n200);
  const a50 = (r: BreadthRow) => share(r.above50, r.n50);
  const step = (W - L - R) / Math.max(1, n - 1);
  const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" data-testid="breadth-chart"
        aria-label={`Share of stocks above their 200-day and 50-day averages from ${formatDate(rows[0].date)} `
          + `to ${formatDate(rows[n - 1].date)}: now ${pct(a200(rows[n - 1]))} and ${pct(a50(rows[n - 1]))}.`}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={v === 0.5 ? styles.mid : styles.grid} />
            <text x={L - 6} y={Y(v) + 4} textAnchor="end" className={styles.tick}>{v * 100}%</text>
          </g>
        ))}
        {monthLabels(rows).map(({ i, label }) => (
          <text key={i} x={X(i)} y={H - 6} textAnchor="middle" className={styles.tick}>{label}</text>
        ))}
        <path d={path(a50)} className={styles.line2} />
        <path d={path(a200)} className={styles.line1} />
        {rows.map((r, i) => (
          <rect key={r.date} x={X(i) - step / 2} y={T} width={step} height={H - T - B} className={styles.hit}>
            <title>{`${formatDate(r.date)}: ${pct(a200(r))} above the 200-day average, ${pct(a50(r))} above the 50-day`}</title>
          </rect>
        ))}
      </svg>
      <figcaption className={styles.legend}>
        <span><i className={styles.key1} aria-hidden="true" /> Above their 200-day average</span>
        <span><i className={styles.key2} aria-hidden="true" /> Above their 50-day average</span>
      </figcaption>
    </figure>
  );
}

/** New 52-week closing highs above the line, new lows below it, session by session. */
export function HighsLowsChart({ rows }: { rows: BreadthRow[] }) {
  const H = 170;
  const n = rows.length;
  const top = Math.max(1, ...rows.map((r) => Math.max(r.newHighs, r.newLows)));
  const X = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const mid = T + (H - T - B) / 2;
  const half = (H - T - B) / 2;
  const step = (W - L - R) / Math.max(1, n - 1);
  const bw = Math.max(1, step - 1);
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" data-testid="highs-lows-chart"
        aria-label={`New 52-week highs and lows each session from ${formatDate(rows[0].date)} to `
          + `${formatDate(rows[n - 1].date)}; at most ${top} on one day.`}>
        <text x={L - 6} y={T + 4} textAnchor="end" className={styles.tick}>{top}</text>
        <text x={L - 6} y={mid + 4} textAnchor="end" className={styles.tick}>0</text>
        <text x={L - 6} y={H - B + 4} textAnchor="end" className={styles.tick}>{top}</text>
        {monthLabels(rows).map(({ i, label }) => (
          <text key={i} x={X(i)} y={H - 6} textAnchor="middle" className={styles.tick}>{label}</text>
        ))}
        {rows.map((r, i) => (
          <g key={r.date}>
            {r.newHighs > 0 && (
              <rect x={X(i) - bw / 2} width={bw} y={mid - (r.newHighs / top) * half}
                height={(r.newHighs / top) * half} className={styles.high} />
            )}
            {r.newLows > 0 && (
              <rect x={X(i) - bw / 2} width={bw} y={mid} height={(r.newLows / top) * half}
                className={styles.low} />
            )}
            <rect x={X(i) - step / 2} y={T} width={step} height={H - T - B} className={styles.hit}>
              <title>{`${formatDate(r.date)}: ${r.newHighs} new highs, ${r.newLows} new lows`}</title>
            </rect>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={mid} y2={mid} className={styles.mid} />
      </svg>
      <figcaption className={styles.legend}>
        <span><i className={styles.keyHigh} aria-hidden="true" /> New 52-week highs</span>
        <span><i className={styles.keyLow} aria-hidden="true" /> New 52-week lows</span>
      </figcaption>
    </figure>
  );
}
