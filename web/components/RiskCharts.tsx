// Small SVG charts for the members' risk and outlook section (SPEC §6.7). Identity is carried by
// labels and the legend, not by color alone; each mark has a native tooltip.

import { formatDate, formatPercent } from "@/lib/format";
import type { BetaPath, Moves, PeHistory } from "@/lib/scores";
import styles from "./RiskOutlook.module.css";

function niceStep(span: number, target = 5): number {
  const raw = span / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
}

function ticks(lo: number, hi: number, target = 5): number[] {
  const step = niceStep(hi - lo, target);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) {
    out.push(Number(v.toFixed(6)));
  }
  return out;
}

/** The Kalman beta over time with its 95% band, the 3-year regression beta and the market's 1. */
export function BetaChart({ b }: { b: Extract<BetaPath, { points: unknown }> }) {
  const W = 440, H = 200, L = 30, R = 8, T = 10, B = 24;
  const pts = b.points;
  const lows = pts.map(([, v, sd]) => v - 1.96 * sd);
  const highs = pts.map(([, v, sd]) => v + 1.96 * sd);
  let y0 = Math.min(0.8, b.ols, ...lows), y1 = Math.max(1.2, b.ols, ...highs);
  const pad = (y1 - y0) * 0.06;
  y0 -= pad; y1 += pad;
  const n = pts.length;
  const X = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const line = pts.map(([, v], i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join("");
  const band = [
    ...highs.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`),
    ...lows.map((v, i) => `L${X(n - 1 - i).toFixed(1)},${Y(lows[n - 1 - i]).toFixed(1)}`),
    "Z",
  ].join("");
  // A label at the first point of each new year.
  const years: { i: number; y: string }[] = [];
  pts.forEach(([d], i) => {
    const y = d.slice(0, 4);
    if (i > 0 && y !== pts[i - 1][0].slice(0, 4)) years.push({ i, y });
  });
  const step = (W - L - R) / Math.max(1, n - 1);
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" data-testid="beta-chart"
        aria-label={`Beta to the S&P 500 from ${formatDate(pts[0][0])} to ${formatDate(pts[n - 1][0])}: `
          + `now ${b.now.toFixed(2)}, 3-year regression ${b.ols.toFixed(2)}.`}>
        {ticks(y0, y1, 4).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={styles.gridline} />
            <text x={L - 6} y={Y(v) + 4} textAnchor="end" className={styles.tick}>{v.toFixed(1)}</text>
          </g>
        ))}
        {years.map(({ i, y }) => (
          <g key={y}>
            <line x1={X(i)} x2={X(i)} y1={T} y2={H - B} className={styles.gridline} />
            <text x={X(i) + 3} y={H - B + 15} className={styles.tick}>{y}</text>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={Y(1)} y2={Y(1)} className={styles.zero} />
        <text x={W - R} y={Y(1) - 4} textAnchor="end" className={styles.tick}>Market = 1</text>
        <path d={band} className={styles.band} />
        <line x1={L} x2={W - R} y1={Y(b.ols)} y2={Y(b.ols)} className={styles.curve} />
        <path d={line} className={styles.betaLine} />
        <circle cx={X(n - 1)} cy={Y(b.now)} r={4} className={styles.betaDot} />
        {pts.map(([d, v, sd], i) => (
          <rect key={d} x={X(i) - step / 2} y={T} width={step} height={H - T - B}
            className={styles.hit}>
            <title>{`${formatDate(d)}: beta ${v.toFixed(2)} (${(v - 1.96 * sd).toFixed(2)} to ${(v + 1.96 * sd).toFixed(2)})`}</title>
          </rect>
        ))}
      </svg>
      <figcaption className={styles.legend}>
        <span><i className={styles.keyLine} aria-hidden="true" /> Beta, day by day</span>
        <span><i className={styles.keyBand} aria-hidden="true" /> Likely range (95%)</span>
        <span><i className={styles.keyCurve} aria-hidden="true" /> 3-year regression</span>
      </figcaption>
    </figure>
  );
}

/** The daily returns as a histogram, with the normal curve of the same mean and spread. */
export function MovesChart({ m }: { m: Extract<Moves, { counts: unknown }> }) {
  const W = 440, H = 180, L = 30, R = 8, T = 8, B = 24;
  const nb = m.counts.length;
  const top = Math.max(...m.counts, ...m.normal) * 1.08;
  const bw = (W - L - R) / nb;
  const X = (i: number) => L + i * bw;
  const Y = (c: number) => T + (1 - c / top) * (H - T - B);
  const curve = m.normal.map((c, i) => `${i ? "L" : "M"}${(X(i) + bw / 2).toFixed(1)},${Y(c).toFixed(1)}`)
    .join("");
  const lo = m.edges[0], hi = m.edges[nb];
  const xOf = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" data-testid="moves-chart"
        aria-label={`Daily returns over ${m.obs} sessions against a normal curve: skew `
          + `${m.skew.toFixed(2)}, excess kurtosis ${m.kurtosis.toFixed(2)}.`}>
        {ticks(0, top, 3).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={styles.gridline} />
            <text x={L - 6} y={Y(v) + 4} textAnchor="end" className={styles.tick}>{v}</text>
          </g>
        ))}
        {m.counts.map((c, i) => (
          <g key={i}>
            <rect x={X(i) + 1} y={Y(c)} width={Math.max(1, bw - 2)} height={Math.max(0, H - B - Y(c))}
              rx={2} className={styles.bar} />
            <title>{`${formatPercent(m.edges[i], 1)} to ${formatPercent(m.edges[i + 1], 1)}`
              + `${i === 0 ? " or lower" : i === nb - 1 ? " or higher" : ""}: ${c} days `
              + `(normal curve: ${m.normal[i].toFixed(1)})`}</title>
          </g>
        ))}
        <path d={curve} className={styles.curve} />
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} className={styles.zero} />
        {ticks(lo + (hi - lo) * 0.06, hi - (hi - lo) * 0.06, 5).map((v) => (
          <text key={v} x={xOf(v)} y={H - B + 15} textAnchor="middle" className={styles.tick}>
            {formatPercent(v, Math.abs(v) < 0.01 && v !== 0 ? 1 : 0)}
          </text>
        ))}
      </svg>
      <figcaption className={styles.legend}>
        <span><i className={styles.keyBar} aria-hidden="true" /> Days with a return in each range</span>
        <span><i className={styles.keyCurve} aria-hidden="true" /> Normal curve, same mean and spread</span>
      </figcaption>
    </figure>
  );
}

/** Month-end P/E with its 10th-90th percentile band, the median and today's P/E. Very high
 *  months are drawn at the top edge (their value is in the tooltip). */
export function PeChart({ p }: { p: PeHistory }) {
  const pts = p.points ?? [];
  if (pts.length < 2 || p.p10 == null || p.p90 == null || p.median == null) return null;
  const W = 440, H = 190, L = 30, R = 8, T = 10, B = 24;
  const vals = pts.flatMap(([, v]) => (v == null ? [] : [v]));
  const top = Math.max(p.p90 * 1.4, (p.now ?? 0) * 1.1);
  let y0 = Math.max(0, Math.min(...vals, p.now ?? Infinity) * 0.9);
  let y1 = Math.min(Math.max(...vals, p.now ?? 0) * 1.05, top);
  if (y1 - y0 < 2) { y0 = Math.max(0, y0 - 1); y1 += 1; }
  const n = pts.length + (p.now != null ? 1 : 0);
  const X = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (Math.min(v, y1) - y0) / (y1 - y0)) * (H - T - B);
  let d = "";
  let pen = false;
  pts.forEach(([, v], i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
    pen = true;
  });
  if (p.now != null && pen) d += `L${X(n - 1).toFixed(1)},${Y(p.now).toFixed(1)}`;
  const years: { i: number; y: string }[] = [];
  pts.forEach(([day], i) => {
    if (i > 0 && day.slice(0, 4) !== pts[i - 1][0].slice(0, 4)) years.push({ i, y: day.slice(0, 4) });
  });
  const step = (W - L - R) / Math.max(1, n - 1);
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" data-testid="pe-chart"
        aria-label={`P/E at each month end since ${formatDate(pts[0][0])}: median ${p.median.toFixed(1)}, `
          + `8 months in 10 between ${p.p10.toFixed(1)} and ${p.p90.toFixed(1)}`
          + `${p.now != null ? `, today ${p.now.toFixed(1)}` : ""}.`}>
        {ticks(y0, y1, 4).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={styles.gridline} />
            <text x={L - 6} y={Y(v) + 4} textAnchor="end" className={styles.tick}>{v}</text>
          </g>
        ))}
        {years.map(({ i, y }) => (
          <g key={y}>
            <line x1={X(i)} x2={X(i)} y1={T} y2={H - B} className={styles.gridline} />
            <text x={X(i) + 3} y={H - B + 15} className={styles.tick}>{y}</text>
          </g>
        ))}
        <rect x={L} width={W - L - R} y={Y(p.p90)} height={Math.max(0, Y(p.p10) - Y(p.p90))}
          className={styles.band} />
        <line x1={L} x2={W - R} y1={Y(p.median)} y2={Y(p.median)} className={styles.curve} />
        <path d={d} className={styles.betaLine} />
        {p.now != null && <circle cx={X(n - 1)} cy={Y(p.now)} r={4} className={styles.betaDot} />}
        {pts.map(([day, v], i) => (
          <rect key={day} x={X(i) - step / 2} y={T} width={step} height={H - T - B} className={styles.hit}>
            <title>{`${formatDate(day)}: ${v == null ? "no P/E (loss over 12 months)" : `P/E ${v.toFixed(1)}`}`}</title>
          </rect>
        ))}
        {p.now != null && (
          <rect x={X(n - 1) - step / 2} y={T} width={step} height={H - T - B} className={styles.hit}>
            <title>{`Today: P/E ${p.now.toFixed(1)}`}</title>
          </rect>
        )}
      </svg>
      <figcaption className={styles.legend}>
        <span><i className={styles.keyLine} aria-hidden="true" /> P/E at month end</span>
        <span><i className={styles.keyBand} aria-hidden="true" /> 8 months in 10</span>
        <span><i className={styles.keyCurve} aria-hidden="true" /> Median</span>
      </figcaption>
    </figure>
  );
}
