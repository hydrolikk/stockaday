"use client";

// The charts of the members' risk and outlook section (SPEC §6.7), in the price chart's style:
// the reading above the chart follows the crosshair. Identity is carried by position, names and
// the legend, not by colour alone.
import { useMemo, useState } from "react";
import { formatDate, formatPercent } from "@/lib/format";
import { placeLabels } from "@/lib/labels";
import type { Point } from "@/lib/ranges";
import { type BetaPath, type Moves, type PeHistory, type Portfolio, peLine, rate } from "@/lib/scores";
import price from "./PriceChart.module.css";
import type { BandRow } from "./chart/band";
import { HistoryChart, type HistoryPoint } from "./chart/HistoryChart";
import { Plot } from "./chart/Plot";
import styles from "./chart/Plot.module.css";

function Reading({ value, about, more, right }: {
  value: string; about: string; more?: string; right?: string;
}) {
  return (
    <>
      <span className={`num ${price.value}`} data-testid="reading">{value}</span>
      <span className={price.date}>{about}</span>
      {more && <span className={`num ${price.date}`}>{more}</span>}
      {right && <span className={`num ${price.rangeChange}`}>{right}</span>}
    </>
  );
}

function Key({ mark, children }: { mark: string; children: string }) {
  return (
    <span className={price.legendItem}><span className={mark} aria-hidden="true" /> {children}</span>
  );
}

/** The Kalman beta over time with its 95% range, the 3-year regression beta and the market's 1. */
export function BetaChart({ b }: { b: Extract<BetaPath, { points: unknown }> }) {
  const { points, band, levels, range } = useMemo(() => {
    const band = b.points.map(([d, v, sd]): BandRow => [d, v - 1.96 * sd, v + 1.96 * sd]);
    return {
      points: b.points.map(([d, v]): HistoryPoint => [d, v]), band,
      levels: [{ value: 1, title: "Market = 1" }, { value: b.ols, title: "3-year regression" }],
      range: [
        Math.min(0.9, b.ols, ...band.map((r) => r[1])), Math.max(1.1, b.ols, ...band.map((r) => r[2])),
      ] as [number, number],
    };
  }, [b]);
  const n = points.length;
  return (
    <HistoryChart testId="beta-chart" points={points} band={band} levels={levels} range={range} digits={2}
      label={`Beta to the S&P 500 from ${formatDate(points[0][0])} to ${formatDate(points[n - 1][0])}: `
        + `now ${b.now.toFixed(2)}, 3-year regression ${b.ols.toFixed(2)}.`}
      readout={(i) => (
        <Reading value={b.points[i][1].toFixed(2)} about={formatDate(b.points[i][0])}
          more={`likely ${band[i][1].toFixed(2)} to ${band[i][2].toFixed(2)}`}
          right={`3-year regression ${b.ols.toFixed(2)}`} />
      )}
      legend={(
        <>
          <Key mark={styles.keyLine}>Beta</Key>
          <Key mark={styles.keyBand}>Likely range (95%)</Key>
        </>
      )} />
  );
}

/** The P/E of every session, its median and the range that held 8 months in 10. Very high values
 *  leave the chart at the top; the reading above gives them. */
export function PeChart({ p, daily, asOf }: { p: PeHistory; daily: Point[]; asOf: string }) {
  const { median, p10, p90, now } = p;
  const chart = useMemo(() => {
    const points = peLine(p, daily, asOf);
    if (points.length < 2 || median == null || p10 == null || p90 == null) return null;
    const vals = points.flatMap(([, v]) => (v == null ? [] : [v]));
    const top = Math.max(p90 * 1.4, (now ?? 0) * 1.1);
    return {
      points,
      band: [[points[0][0], p10, p90], [points[points.length - 1][0], p10, p90]] as BandRow[],
      levels: [{ value: median, title: "Median" }],
      range: [Math.min(p10, ...vals), Math.min(Math.max(p90, ...vals), top)] as [number, number],
    };
  }, [p, daily, asOf, median, p10, p90, now]);
  if (!chart || median == null || p10 == null || p90 == null) return null;
  const { points } = chart;
  return (
    <HistoryChart testId="pe-chart" {...chart} digits={1}
      label={`P/E since ${formatDate(points[0][0])}: median ${median.toFixed(1)}, `
        + `8 months in 10 between ${p10.toFixed(1)} and ${p90.toFixed(1)}`
        + `${now != null ? `, now ${now.toFixed(1)}` : ""}.`}
      readout={(i) => {
        const [day, v] = points[i];
        return (
          <Reading value={v == null ? "No P/E" : v.toFixed(1)} about={formatDate(day)}
            more={v == null ? "no profit over the last 12 months" : undefined}
            right={`Median ${median.toFixed(1)}`} />
        );
      }}
      legend={(
        <>
          <Key mark={styles.keyLine}>P/E</Key>
          <Key mark={styles.keyBand}>8 months in 10</Key>
        </>
      )} />
  );
}

/** The daily returns as a histogram, down days and up days, with the normal curve of the same
 *  mean and spread and the lines 3 standard deviations out. */
export function MovesChart({ m }: { m: Extract<Moves, { counts: unknown }> }) {
  const [at, setAt] = useState<number | null>(null);
  const n = m.counts.length;
  const lo = m.edges[0], hi = m.edges[n], width = (hi - lo) / n;
  const top = Math.max(...m.counts, ...m.normal) * 1.08;
  const digits = [0, 1, 2].find((d) => Math.abs(width * 100 * 10 ** d - Math.round(width * 100 * 10 ** d)) < 1e-6) ?? 1;
  const pct = (v: number) => formatPercent(v, digits);
  const days = (c: number) => `${c} ${c === 1 ? "day" : "days"}`;
  const span = (i: number) => (i === 0 ? `${pct(m.edges[1])} or lower`
    : i === n - 1 ? `${pct(m.edges[i])} or higher` : `${pct(m.edges[i])} to ${pct(m.edges[i + 1])}`);
  // The same normal curve as the expected days per bar, drawn smooth.
  const normal = (v: number) =>
    (m.obs * width * Math.exp(-0.5 * ((v - m.mean) / m.sd) ** 2)) / (m.sd * Math.sqrt(2 * Math.PI));
  return (
    <figure className={styles.figure}>
      <div className={price.readout}>
        {at == null
          ? <Reading value={`±${rate(m.sd, 2)}`} about="a typical day" right={`${m.obs} sessions`} />
          : <Reading value={days(m.counts[at])} about={span(at)} right={`A normal curve expects ${m.normal[at].toFixed(1)}`} />}
      </div>
      <Plot testId="moves-chart" x={[lo, hi]} y={[0, top]} yTicks={4}
        formatX={(v) => formatPercent(v, Number.isInteger(Number((v * 100).toFixed(6))) ? 0 : 1)} formatY={String}
        label={`Daily returns over ${m.obs} sessions against a normal curve: skew ${m.skew.toFixed(2)}, `
          + `excess kurtosis ${m.kurtosis.toFixed(2)}.`}
        cursor={at == null ? null : {
          x: (m.edges[at] + m.edges[at + 1]) / 2, y: m.counts[at], xText: span(at), yText: String(m.counts[at]),
        }}
        onPoint={(p) => setAt(p && Math.max(0, Math.min(n - 1, Math.floor((p.px / p.s.right) * n))))}>
        {(s, cross) => {
          const steps = Array.from({ length: 121 }, (_, i) => lo + ((hi - lo) * i) / 120);
          return (
            <>
              {m.counts.map((c, i) => {
                const x0 = Math.round(s.x(m.edges[i])), x1 = Math.round(s.x(m.edges[i + 1]));
                return (
                  <rect key={i} x={x0 + 0.5} width={Math.max(1, x1 - x0 - 1)} y={s.y(c)}
                    height={Math.max(0, s.bottom - s.y(c))}
                    className={`${m.edges[i] + m.edges[i + 1] < 0 ? styles.down : styles.up} ${at === i ? styles.on : ""}`}
                    data-testid="moves-bar" />
                );
              })}
              {cross}
              <path className={styles.curve}
                d={steps.map((v, i) => `${i ? "L" : "M"}${s.x(v).toFixed(1)},${s.y(normal(v)).toFixed(1)}`).join("")} />
              {[-3, 3].map((k) => {
                const x = s.x(m.mean + k * m.sd);
                return (
                  <g key={k} aria-hidden="true">
                    <line x1={x} x2={x} y1={s.top} y2={s.bottom} className={styles.marker} />
                    <text x={x + (k < 0 ? -6 : 6)} y={s.top + 10} textAnchor={k < 0 ? "end" : "start"}
                      className={styles.note}>{k < 0 ? "−3 SD" : "+3 SD"}</text>
                  </g>
                );
              })}
            </>
          );
        }}
      </Plot>
      <figcaption className={price.legend}>
        <Key mark={styles.keyDown}>Down days</Key>
        <Key mark={styles.keyUp}>Up days</Key>
        <Key mark={styles.keyCurve}>Normal curve, same mean and spread</Key>
      </figcaption>
    </figure>
  );
}

/** Past yearly volatility (across) against past yearly return (up): the five stocks, the mix and
 *  the best mixes of the five. */
export function FrontierChart({ p }: { p: Extract<Portfolio, { rows: unknown }> }) {
  const [at, setAt] = useState<number | null>(null);
  const pts = [
    { text: "Mix", vol: p.mix.vol, ret: p.mix.ret, kind: styles.mix, r: 7 },
    ...p.rows.map((r, i) => ({
      text: r.ticker, vol: r.vol, ret: r.ret, kind: i === 0 ? styles.self : styles.partner, r: i === 0 ? 6 : 5,
    })),
  ];
  const vols = [...pts.map((q) => q.vol), ...p.frontier.map((q) => q[0])];
  const rets = [0, ...pts.map((q) => q.ret), ...p.frontier.map((q) => q[1])];
  const pad = (v: number[], k: number): [number, number] => {
    const lo = Math.min(...v), hi = Math.max(...v);
    return [lo - (hi - lo) * k, hi + (hi - lo) * k];
  };
  const label = (v: number) => `${Math.round(v * 100)}%`.replace("-", "−");
  const shown = pts[at ?? 0];
  return (
    <figure className={styles.figure}>
      <div className={price.readout}>
        <Reading value={shown.text} about={`return ${rate(shown.ret)} a year`} more={`volatility ${rate(shown.vol)}`} />
      </div>
      <Plot testId="frontier-chart" x={pad(vols, 0.1)} y={pad(rets, 0.08)} formatX={label} formatY={label}
        names={{ x: "Volatility a year", y: "Return a year" }}
        label={`Past yearly return against volatility: ${p.rows.map((r) =>
          `${r.ticker} ${label(r.ret)} at ${label(r.vol)}`).join(", ")}; the mix `
          + `${label(p.mix.ret)} at ${label(p.mix.vol)}.`}
        cursor={at == null ? null : { x: shown.vol, y: shown.ret, xText: rate(shown.vol), yText: rate(shown.ret) }}
        onPoint={(q) => {
          if (!q) { setAt(null); return; }
          const d = pts.map((t) => Math.hypot(q.s.x(t.vol) - q.px, q.s.y(t.ret) - q.py));
          setAt(d.indexOf(Math.min(...d)));
        }}>
        {(s, cross) => {
          const places = placeLabels(pts.map((q) => ({ x: s.x(q.vol), y: s.y(q.ret), text: q.text })), s);
          return (
            <>
              {cross}
              <path className={styles.edge}
                d={p.frontier.map(([v, r], i) => `${i ? "L" : "M"}${s.x(v).toFixed(1)},${s.y(r).toFixed(1)}`).join("")} />
              {pts.map((q, i) => (
                <g key={q.text}>
                  <circle cx={s.x(q.vol)} cy={s.y(q.ret)} r={q.r} className={`${styles.point} ${q.kind}`} />
                  <text x={places[i].x} y={places[i].y} textAnchor={places[i].anchor} className={styles.name}>{q.text}</text>
                </g>
              ))}
            </>
          );
        }}
      </Plot>
      <figcaption className={price.legend}>
        <Key mark={styles.keyMix}>The mix</Key>
        <Key mark={styles.keySelf}>{p.rows[0].ticker}</Key>
        <Key mark={styles.keyPartner}>Partners</Key>
        <Key mark={styles.keyEdge}>Best mixes of the five</Key>
      </figcaption>
    </figure>
  );
}
