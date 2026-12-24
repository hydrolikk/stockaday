"use client";

// Small SVG charts for the analytics cards (SPEC §6.3), following the dataviz conventions:
// 2px lines, bars with a 4px rounded data end anchored at the zero line, markers ≥ 8px with
// a surface ring, recessive grid, text in text inks, a hover tooltip on every chart, a legend
// for two series plus direct labels, and a data table under each chart (in the card).
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { linear, nearestIndex, niceTicks } from "@/lib/analytics";
import { formatDate, formatPercent } from "@/lib/format";
import { type Cell, type RatioFormat, fitValues, formatRatioValue, splitAtZero } from "@/lib/ratios";
import styles from "./AnalyticsSection.module.css";

const FONT = 11;

/** The width a chart may take: 0 until it is measured. Until then the chart leaves an empty box of its
    own height, so the page is as long as it will be and Back finds the place it left. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const w = 180;
  const left = Math.max(0, Math.min(x + 12, width - w));
  return (
    <div className={styles.tooltip} style={{ left, top: Math.max(0, y - 8), width: w }} role="presentation">
      {children}
    </div>
  );
}

function shortMonth(iso: string): string {
  const [, d, y] = formatDate(iso).split(" ");
  return `${d} ${y.slice(2)}`;
}

/** Path of a vertical bar from y0 (baseline) to y1 with a rounded data end. */
function barPath(x: number, w: number, y0: number, y1: number, r = 4): string {
  const h = Math.abs(y1 - y0);
  const rr = Math.min(r, w / 2, h);
  if (h < 0.5) return `M${x},${y0}h${w}`;
  if (y1 < y0) {
    return `M${x},${y0}V${y1 + rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 + rr}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 - rr}V${y0}Z`;
}

function YAxis({ ticks, y, left, right, fmt, zero }: {
  ticks: number[]; y: (v: number) => number; left: number; right: number;
  fmt: (v: number) => string; zero?: number;
}) {
  return (
    <g aria-hidden="true">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={right} y1={y(t)} y2={y(t)}
            stroke={t === zero ? "var(--text-muted)" : "var(--grid)"} strokeWidth={1} />
          <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={FONT}
            fill="var(--text-muted)" className="num">{fmt(t)}</text>
        </g>
      ))}
    </g>
  );
}

const pct0 = (v: number) => formatPercent(v, Math.abs(v) < 0.1 && v !== 0 ? 1 : 0).replace("+", "");

// --- 1. Earnings reactions ------------------------------------------------------------------

export function EarningsChart({ events, ticker }: { events: [string, number, number][]; ticker: string }) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 170;
  const m = { top: 10, right: 6, bottom: 22, left: 44 };
  const values = events.flatMap(([, r, rm]) => [r, rm, 0]);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const y = linear(ticks[0], ticks[ticks.length - 1], height - m.bottom, m.top);
  const band = (width - m.left - m.right) / Math.max(1, events.length);
  const barW = Math.max(6, Math.min(22, band * 0.55));
  const cx = (i: number) => m.left + band * (i + 0.5);
  const every = Math.ceil(56 / Math.max(1, band));

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - box.left) / band);
    setHover(i >= 0 && i < events.length ? i : null);
  };
  const h = hover == null ? null : events[hover];
  return (
    <div ref={ref} className={styles.chartBox} data-testid="earnings-chart" data-bars={events.length}>
      {width > 0 ? (
        <svg width={width} height={height} role="img"
          aria-label={`${ticker} return on each of the last ${events.length} earnings days, with the S&P 500 on the same day. Values are in the table below.`}>
          <YAxis ticks={ticks} y={y} left={m.left} right={width - m.right} fmt={pct0} zero={0} />
          {events.map(([d, r, rm], i) => (
            <g key={d} opacity={hover == null || hover === i ? 1 : 0.55}>
              <path d={barPath(cx(i) - barW / 2, barW, y(0), y(r))} fill="var(--series-1)" />
              <circle cx={cx(i)} cy={y(rm)} r={4} fill="var(--text-secondary)"
                stroke="var(--surface-0)" strokeWidth={2} data-testid="market-marker" />
              {i % every === (events.length - 1) % every && (
                <text x={cx(i)} y={height - 6} textAnchor="middle" fontSize={FONT} fill="var(--text-muted)">
                  {shortMonth(d)}
                </text>
              )}
            </g>
          ))}
          <rect x={m.left} y={0} width={Math.max(0, width - m.left - m.right)} height={height}
            fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)}
            data-testid="earnings-hover" />
        </svg>
      ) : <div style={{ height }} />}
      {h && hover != null && (
        <Tooltip x={cx(hover)} y={Math.min(y(h[1]), y(h[2]))} width={width}>
          <strong>{formatDate(h[0])}</strong>
          <span><i className={styles.keyBar} /> {ticker} <b className="num">{formatPercent(h[1])}</b></span>
          <span><i className={styles.keyDot} /> S&amp;P 500 <b className="num">{formatPercent(h[2])}</b></span>
          <span className="muted">Abnormal <b className="num">{formatPercent(h[1] - h[2])}</b></span>
        </Tooltip>
      )}
      <p className={styles.legend}>
        <span><i className={styles.keyBar} /> {ticker} on the earnings day</span>
        <span><i className={styles.keyDot} /> S&amp;P 500 the same day</span>
      </p>
    </div>
  );
}

// --- 3. Year to date vs sector --------------------------------------------------------------

export function YtdChart({ points, ticker, sector }: {
  points: [string, number, number | null][]; ticker: string; sector: string | null;
}) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const hasSector = points.some((p) => p[2] != null);
  const height = 190;
  const m = { top: 12, right: 10, bottom: 22, left: 44 };
  const labelW = 74; // direct labels at the line ends
  const plotRight = width - m.right - labelW;
  const values = points.flatMap(([, s, x]) => (x == null ? [s] : [s, x]));
  const ticks = niceTicks(Math.min(100, ...values), Math.max(100, ...values), 4);
  const y = linear(ticks[0], ticks[ticks.length - 1], height - m.bottom, m.top);
  const x = linear(0, Math.max(1, points.length - 1), m.left, plotRight);
  const xs = points.map((_, i) => x(i));
  const line = (k: 1 | 2) => {
    let d = "";
    let pen = false;
    points.forEach((p, i) => {
      const v = p[k];
      if (v == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${xs[i].toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const last = points[points.length - 1];
  // Direct labels: at the line ends, nudged apart when they would overlap.
  let ys = y(last[1]);
  let yx = last[2] != null ? y(last[2]) : null;
  if (yx != null && Math.abs(ys - yx) < 14) {
    const mid = (ys + yx) / 2;
    const up = ys <= yx ? -7 : 7;
    ys = mid + up;
    yx = mid - up;
  }
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(nearestIndex(xs, e.clientX - box.left + m.left));
  };
  const h = hover == null ? null : points[hover];
  const asPct = (v: number) => formatPercent(v / 100 - 1, 1);
  const monthTicks = (() => {
    const out: number[] = [];
    let prev = "";
    points.forEach(([d], i) => {
      const mon = d.slice(0, 7);
      if (i > 0 && mon !== prev) out.push(i);
      prev = mon;
    });
    const step = Math.ceil(out.length / Math.max(1, Math.floor((plotRight - m.left) / 48)));
    return out.filter((_, k) => k % step === 0);
  })();
  const sectorName = sector ?? "Sector";
  return (
    <div ref={ref} className={styles.chartBox} data-testid="ytd-chart" data-points={points.length}>
      {width > 0 ? (
        <svg width={width} height={height} role="img"
          aria-label={`${ticker}${hasSector ? ` and the ${sectorName} sector index` : ""} since the start of the year, rebased to 100. Values are summarised above the chart.`}>
          <YAxis ticks={ticks} y={y} left={m.left} right={plotRight} fmt={(v) => String(v)} zero={100} />
          {monthTicks.map((i) => (
            <text key={i} x={xs[i]} y={height - 6} textAnchor="middle" fontSize={FONT} fill="var(--text-muted)">
              {formatDate(points[i][0]).split(" ")[1]}
            </text>
          ))}
          {hasSector && <path d={line(2)} fill="none" stroke="var(--series-2)" strokeWidth={2} strokeLinejoin="round" />}
          <path d={line(1)} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
          <text x={plotRight + 8} y={ys} dy="0.32em" fontSize={FONT} fill="var(--text-primary)" fontWeight={600}>{ticker}</text>
          {yx != null && (
            <text x={plotRight + 8} y={yx} dy="0.32em" fontSize={FONT} fill="var(--text-secondary)">Sector</text>
          )}
          {h && hover != null && (
            <g aria-hidden="true">
              <line x1={xs[hover]} x2={xs[hover]} y1={m.top} y2={height - m.bottom} stroke="var(--text-muted)" strokeDasharray="3 3" />
              {h[2] != null && <circle cx={xs[hover]} cy={y(h[2])} r={4} fill="var(--series-2)" stroke="var(--surface-0)" strokeWidth={2} />}
              <circle cx={xs[hover]} cy={y(h[1])} r={4} fill="var(--series-1)" stroke="var(--surface-0)" strokeWidth={2} />
            </g>
          )}
          <rect x={m.left} y={0} width={Math.max(0, plotRight - m.left)} height={height} fill="transparent"
            onPointerMove={onMove} onPointerLeave={() => setHover(null)} data-testid="ytd-hover" />
        </svg>
      ) : <div style={{ height }} />}
      {h && hover != null && (
        <Tooltip x={xs[hover]} y={y(h[1])} width={width}>
          <strong>{formatDate(h[0])}</strong>
          <span><i className={styles.keyLine1} /> {ticker} <b className="num">{asPct(h[1])}</b></span>
          {h[2] != null && <span><i className={styles.keyLine2} /> Sector <b className="num">{asPct(h[2])}</b></span>}
        </Tooltip>
      )}
      {hasSector && (
        <p className={styles.legend}>
          <span><i className={styles.keyLine1} /> {ticker}</span>
          <span><i className={styles.keyLine2} /> {sectorName} sector index (equal-weighted)</span>
        </p>
      )}
    </div>
  );
}

// --- 4. Drawdown ----------------------------------------------------------------------------

export function DrawdownChart({ points, ticker }: { points: [string, number][]; ticker: string }) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 150;
  const m = { top: 8, right: 8, bottom: 22, left: 44 };
  const low = Math.min(-0.01, ...points.map((p) => p[1]));
  const ticks = niceTicks(low, 0, 3);
  const y = linear(ticks[0], 0, height - m.bottom, m.top);
  const x = linear(0, Math.max(1, points.length - 1), m.left, width - m.right);
  const xs = points.map((_, i) => x(i));
  const top = points.map((p, i) => `${i ? "L" : "M"}${xs[i].toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  const area = points.length
    ? `${top}L${xs[xs.length - 1].toFixed(1)},${y(0)}L${xs[0].toFixed(1)},${y(0)}Z` : "";
  const years = points.flatMap(([d], i) =>
    i > 0 && d.slice(0, 4) !== points[i - 1][0].slice(0, 4) ? [i] : []);
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(nearestIndex(xs, e.clientX - box.left + m.left));
  };
  const h = hover == null ? null : points[hover];
  return (
    <div ref={ref} className={styles.chartBox} data-testid="drawdown-chart" data-points={points.length}>
      {width > 0 ? (
        <svg width={width} height={height} role="img"
          aria-label={`${ticker} drawdown from its running peak, weekly. Key values are listed above the chart.`}>
          <YAxis ticks={ticks} y={y} left={m.left} right={width - m.right} fmt={pct0} zero={0} />
          {years.map((i) => (
            <text key={i} x={xs[i]} y={height - 6} textAnchor="middle" fontSize={FONT} fill="var(--text-muted)">
              {points[i][0].slice(0, 4)}
            </text>
          ))}
          <path d={area} fill="var(--series-1-fill)" />
          <path d={top} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
          {h && hover != null && (
            <g aria-hidden="true">
              <line x1={xs[hover]} x2={xs[hover]} y1={m.top} y2={height - m.bottom} stroke="var(--text-muted)" strokeDasharray="3 3" />
              <circle cx={xs[hover]} cy={y(h[1])} r={4} fill="var(--series-1)" stroke="var(--surface-0)" strokeWidth={2} />
            </g>
          )}
          <rect x={m.left} y={0} width={Math.max(0, width - m.left - m.right)} height={height} fill="transparent"
            onPointerMove={onMove} onPointerLeave={() => setHover(null)} data-testid="drawdown-hover" />
        </svg>
      ) : <div style={{ height }} />}
      {h && hover != null && (
        <Tooltip x={xs[hover]} y={y(h[1])} width={width}>
          <strong>Week ending {formatDate(h[0])}</strong>
          <span>Below peak <b className="num">{formatPercent(h[1], 1)}</b></span>
        </Tooltip>
      )}
    </div>
  );
}

// --- 8. Where the price sits ---------------------------------------------------------------

/** The last year, weekly: the price with its 50- and 200-day averages. */
export function TrendChart({ points, ticker }: {
  points: [string, number, number, number][]; ticker: string;
}) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 180;
  const m = { top: 10, right: 8, bottom: 22, left: 48 };
  const values = points.flatMap((p) => [p[1], p[2], p[3]]);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const y = linear(ticks[0], ticks[ticks.length - 1], height - m.bottom, m.top);
  const x = linear(0, Math.max(1, points.length - 1), m.left, width - m.right);
  const xs = points.map((_, i) => x(i));
  const line = (k: 1 | 2 | 3) =>
    points.map((p, i) => `${i ? "L" : "M"}${xs[i].toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const months = points.flatMap(([d], i) =>
    i > 0 && d.slice(0, 7) !== points[i - 1][0].slice(0, 7) ? [i] : []);
  const step = Math.ceil(months.length / Math.max(1, Math.floor((width - m.left) / 48)));
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(nearestIndex(xs, e.clientX - box.left + m.left));
  };
  const h = hover == null ? null : points[hover];
  const price = (v: number) => `$${v.toFixed(2)}`;
  // Axis labels share one format: whole dollars when the ticks are a dollar or more apart.
  const tickDigits = ticks.length > 1 && ticks[1] - ticks[0] >= 1 ? 0 : 2;
  const tick = (v: number) => `$${v.toFixed(tickDigits)}`;
  return (
    <div ref={ref} className={styles.chartBox} data-testid="trend-chart" data-points={points.length}>
      {width > 0 ? (
        <svg width={width} height={height} role="img"
          aria-label={`${ticker} over the last year, weekly, with its 50-day and 200-day averages. Key values are listed above the chart.`}>
          <YAxis ticks={ticks} y={y} left={m.left} right={width - m.right} fmt={tick} />
          {months.filter((_, k) => k % step === 0).map((i) => (
            <text key={i} x={xs[i]} y={height - 6} textAnchor="middle" fontSize={FONT} fill="var(--text-muted)">
              {formatDate(points[i][0]).split(" ")[1]}
            </text>
          ))}
          <path d={line(3)} fill="none" stroke="var(--text-secondary)" strokeWidth={2} strokeDasharray="5 4" />
          <path d={line(2)} fill="none" stroke="var(--series-2)" strokeWidth={2} strokeLinejoin="round" />
          <path d={line(1)} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
          {h && hover != null && (
            <g aria-hidden="true">
              <line x1={xs[hover]} x2={xs[hover]} y1={m.top} y2={height - m.bottom} stroke="var(--text-muted)" strokeDasharray="3 3" />
              <circle cx={xs[hover]} cy={y(h[1])} r={4} fill="var(--series-1)" stroke="var(--surface-0)" strokeWidth={2} />
            </g>
          )}
          <rect x={m.left} y={0} width={Math.max(0, width - m.left - m.right)} height={height} fill="transparent"
            onPointerMove={onMove} onPointerLeave={() => setHover(null)} data-testid="trend-hover" />
        </svg>
      ) : <div style={{ height }} />}
      {h && hover != null && (
        <Tooltip x={xs[hover]} y={y(h[1])} width={width}>
          <strong>Week ending {formatDate(h[0])}</strong>
          <span><i className={styles.keyLine1} /> {ticker} <b className="num">{price(h[1])}</b></span>
          <span><i className={styles.keyLine2} /> 50-day <b className="num">{price(h[2])}</b></span>
          <span><i className={styles.keyDash} /> 200-day <b className="num">{price(h[3])}</b></span>
        </Tooltip>
      )}
      <p className={styles.legend}>
        <span><i className={styles.keyLine1} /> {ticker} (dividends reinvested)</span>
        <span><i className={styles.keyLine2} /> 50-day average</span>
        <span><i className={styles.keyDash} /> 200-day average</span>
      </p>
    </div>
  );
}

// --- 6. Financial ratios: DuPont and leverage -----------------------------------------------

type YearValue = [string, number | null]; // label, value (null: n/a or n/m)

/** One small bar chart per DuPont factor: a bar per fiscal year, its value across the zero line from it
    (under a bar that goes up, above one that goes down), and the years under them all. */
export function SmallBars({ title, values, format, testId }: {
  title: string; values: YearValue[]; format: RatioFormat; testId?: string;
}) {
  const { ref, width } = useWidth();
  const height = 104;
  const m = { top: 4, right: 2, bottom: 18, left: 2 };
  const nums = values.map(([, v]) => v);
  const { above, scale, naBelow } = splitAtZero(nums, height - m.top - m.bottom, 13);
  const zero = m.top + above;
  const band = (width - m.left - m.right) / Math.max(1, values.length);
  const barW = Math.max(8, Math.min(28, band * 0.6));
  const cx = (i: number) => m.left + band * (i + 0.5);
  const { texts, unit } = fitValues(nums, format, width > 0 ? band : Infinity);
  return (
    <figure className={styles.small} data-testid={testId}>
      <figcaption>{title}{unit && <span>{`\u00a0${unit}`}</span>}</figcaption>
      <div ref={ref} className={styles.chartBox}>
        {width > 0 ? (
          <svg width={width} height={height} role="img"
            aria-label={`${title}: ${values.map(([l, v]) => `${l} ${v == null ? "n/a" : formatRatioValue(v, format)}`).join(", ")}`}>
            <line x1={m.left} x2={width - m.right} y1={zero} y2={zero} stroke="var(--text-muted)" strokeWidth={1} />
            {values.map(([label, v], i) => (
              <g key={label}>
                {v != null && <path d={barPath(cx(i) - barW / 2, barW, zero, zero - v * scale)} fill="var(--series-1)" />}
                <text x={cx(i)} y={(v == null ? naBelow : v >= 0) ? zero + 11 : zero - 4} textAnchor="middle"
                  fontSize={10} fill="var(--text-secondary)" className="num">
                  {texts[i]}
                </text>
                <text x={cx(i)} y={height - 4} textAnchor="middle" fontSize={10} fill="var(--text-muted)">{label}</text>
              </g>
            ))}
          </svg>
        ) : <div style={{ height }} />}
      </div>
    </figure>
  );
}

const cellValue = (c: Cell): number | null => (c[1] === "ok" ? c[0] : null);

/** Actual ROE beside the estimate without debt, paired bars per fiscal year. */
export function LeverageChart({ rows }: { rows: [string, number, Cell, Cell, number | null, boolean][] }) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 170;
  const m = { top: 10, right: 6, bottom: 22, left: 44 };
  const vals = rows.flatMap((r) => [cellValue(r[2]), cellValue(r[3])]).filter((v): v is number => v != null);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const y = linear(ticks[0], ticks[ticks.length - 1], height - m.bottom, m.top);
  const band = (width - m.left - m.right) / Math.max(1, rows.length);
  const barW = Math.max(6, Math.min(20, band * 0.3));
  const cx = (i: number) => m.left + band * (i + 0.5);
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - box.left) / band);
    setHover(i >= 0 && i < rows.length ? i : null);
  };
  const h = hover == null ? null : rows[hover];
  return (
    <div ref={ref} className={styles.chartBox} data-testid="leverage-chart" data-bars={rows.length}>
      {width > 0 ? (
        <svg width={width} height={height} role="img"
          aria-label="Actual return on equity beside our estimate of it without debt, per fiscal year. Values are in the table below.">
          <YAxis ticks={ticks} y={y} left={m.left} right={width - m.right} fmt={pct0} zero={0} />
          {rows.map((r, i) => {
            const roe = cellValue(r[2]);
            const rwd = cellValue(r[3]);
            return (
              <g key={r[0]} opacity={hover == null || hover === i ? 1 : 0.55}>
                {roe != null && <path d={barPath(cx(i) - barW - 1, barW, y(0), y(roe))} fill="var(--series-1)" />}
                {rwd != null && <path d={barPath(cx(i) + 1, barW, y(0), y(rwd))} fill="var(--series-2)" />}
                <text x={cx(i)} y={height - 6} textAnchor="middle" fontSize={FONT} fill="var(--text-muted)">FY{r[1]}</text>
              </g>
            );
          })}
          <rect x={m.left} y={0} width={Math.max(0, width - m.left - m.right)} height={height}
            fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
      ) : <div style={{ height }} />}
      {h && hover != null && (
        <Tooltip x={cx(hover)} y={m.top + 20} width={width}>
          <strong>FY{h[1]}</strong>
          <span><i className={styles.keyBar} /> Actual ROE <b className="num">{formatRatioValue(cellValue(h[2]), "pct")}</b></span>
          <span><i className={styles.keyBar2} /> Estimated without debt <b className="num">{formatRatioValue(cellValue(h[3]), "pct")}</b></span>
        </Tooltip>
      )}
      <p className={styles.legend}>
        <span><i className={styles.keyBar} /> Actual ROE</span>
        <span><i className={styles.keyBar2} /> Estimated ROE without debt</span>
      </p>
    </div>
  );
}
