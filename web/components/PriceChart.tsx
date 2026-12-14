"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ColorType, CrosshairMode, LineSeries, createChart,
  type IChartApi, type ISeriesApi, type MouseEventParams, type Time,
} from "lightweight-charts";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import { DEFAULT_RANGE, RANGES, RANGE_LABELS, sliceRange, type Point, type Range } from "@/lib/ranges";
import styles from "./PriceChart.module.css";

const TABLE_ROWS = 60;

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function themeOptions() {
  return {
    layout: {
      background: { type: ColorType.Solid, color: cssVar("--surface-1") },
      textColor: cssVar("--text-secondary"),
    },
    grid: { vertLines: { visible: false }, horzLines: { color: cssVar("--grid") } },
    crosshair: {
      vertLine: { color: cssVar("--text-muted"), labelBackgroundColor: cssVar("--text-secondary") },
      horzLine: { color: cssVar("--text-muted"), labelBackgroundColor: cssVar("--text-secondary") },
    },
  };
}

export function PriceChart({ ticker, daily, weekly }: {
  ticker: string; daily: Point[]; weekly: Point[];
}) {
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const [hover, setHover] = useState<Point | null>(null);
  const slice = useMemo(() => sliceRange(daily, weekly, range), [daily, weekly, range]);
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Line"> | null>(null);

  // Create the chart once; follow the light/dark setting.
  useEffect(() => {
    if (!container.current) return;
    const c = createChart(container.current, {
      autoSize: true,
      ...themeOptions(),
      layout: { ...themeOptions().layout, attributionLogo: true, fontFamily: "inherit" },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
      crosshair: { ...themeOptions().crosshair, mode: CrosshairMode.Magnet },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: false },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    });
    const s = c.addSeries(LineSeries, {
      color: cssVar("--series-1"), lineWidth: 2, priceLineVisible: false,
      lastValueVisible: true, crosshairMarkerRadius: 4,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    const onMove = (p: MouseEventParams<Time>) => {
      const d = p.time ? p.seriesData.get(s) : undefined;
      setHover(d && "value" in d ? [String(p.time), d.value as number] : null);
    };
    c.subscribeCrosshairMove(onMove);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => {
      c.applyOptions(themeOptions());
      s.applyOptions({ color: cssVar("--series-1") });
    };
    media.addEventListener("change", onTheme);
    chart.current = c;
    series.current = s;
    return () => {
      media.removeEventListener("change", onTheme);
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  // Show the selected range.
  useEffect(() => {
    if (!series.current || !chart.current) return;
    series.current.setData(slice.points.map(([time, value]) => ({ time, value })));
    chart.current.timeScale().fitContent();
  }, [slice]);

  const shown = hover ?? slice.points[slice.points.length - 1] ?? null;
  const tableRows = slice.points.slice(-TABLE_ROWS).reverse();

  return (
    <section className="card section" aria-labelledby="chart-title">
      <div className={styles.toolbar}>
        <h2 id="chart-title" className="section-title" style={{ margin: 0 }}>
          Price <span className="visually-hidden">history of {ticker}</span>
        </h2>
        <div role="group" aria-label="Time range" className={styles.ranges}>
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className={styles.range}
              aria-pressed={r === range}
              onClick={() => setRange(r)}
            >
              {RANGE_LABELS[r]}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.readout} aria-live="polite">
        {shown ? (
          <>
            <span className={`num ${styles.value}`}>{formatPrice(shown[1])}</span>
            <span className={styles.date}>
              {slice.granularity === "weekly" ? "Week ending " : ""}{formatDate(shown[0])}
            </span>
          </>
        ) : (
          <span className="muted">No price data</span>
        )}
        {slice.change != null && slice.from && (
          <span className={`num ${styles.rangeChange}`} data-testid="range-change">
            {formatPercent(slice.change)} since {formatDate(slice.from)}
          </span>
        )}
      </div>

      <div
        ref={container}
        className={styles.chart}
        data-testid="price-chart"
        data-range={range}
        data-points={slice.points.length}
        data-granularity={slice.granularity}
        role="img"
        aria-label={
          slice.from && slice.to
            ? `${ticker} closing price from ${formatDate(slice.from)} to ${formatDate(slice.to)}, ` +
              `${formatPercent(slice.change)} over the period`
            : `${ticker}: no price data`
        }
      />
      {slice.granularity === "weekly" && (
        <p className={styles.note}>Weekly closes. Prices are adjusted for splits, not dividends.</p>
      )}
      {slice.granularity === "daily" && (
        <p className={styles.note}>Daily closes. Prices are adjusted for splits, not dividends.</p>
      )}

      <details className={styles.table}>
        <summary>Data table</summary>
        <table className="num">
          <caption className="visually-hidden">{ticker} closing prices, newest first</caption>
          <thead><tr><th scope="col">{slice.granularity === "weekly" ? "Week ending" : "Date"}</th><th scope="col">Close</th></tr></thead>
          <tbody>
            {tableRows.map(([d, c]) => (
              <tr key={d}><td>{formatDate(d)}</td><td>{formatPrice(c)}</td></tr>
            ))}
          </tbody>
        </table>
        {slice.points.length > TABLE_ROWS && (
          <p className={styles.note}>The {TABLE_ROWS} most recent of {slice.points.length} rows.</p>
        )}
      </details>
    </section>
  );
}
