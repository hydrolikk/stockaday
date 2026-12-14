"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ColorType, CrosshairMode, LineSeries, createChart,
  type IChartApi, type ISeriesApi, type MouseEventParams, type Time,
} from "lightweight-charts";
import { EventDots, type DotColors } from "@/components/chart/eventDots";
import { SpikeTicks } from "@/components/chart/spikeTicks";
import { EventPopover, type PopoverState } from "@/components/EventPopover";
import { spikeTimes } from "@/lib/analytics";
import { type ChartEvent, eventsAt, groupEvents, nearestDot } from "@/lib/events";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import { DEFAULT_RANGE, RANGES, RANGE_LABELS, sliceRange, type Point, type Range } from "@/lib/ranges";
import styles from "./PriceChart.module.css";

const TABLE_ROWS = 60;

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function dotColors(): DotColors {
  return {
    filing: cssVar("--event-filing"), news: cssVar("--event-news"), ring: cssVar("--surface-1"),
    inkOnFiling: "#0b0b0b", inkOnNews: "#ffffff", // dataviz palette: labels inside fills
  };
}

const POPOVER_WIDTH = 320;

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

export function PriceChart({ ticker, daily, weekly, events, spikes = [], newsFrom = null }: {
  ticker: string; daily: Point[]; weekly: Point[]; events: ChartEvent[];
  spikes?: string[]; // volume-spike sessions (SPEC §6.3 metric 5)
  newsFrom?: string | null; // news is fetched from this date on (SPEC §5.3)
}) {
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const [hover, setHover] = useState<Point | null>(null);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const slice = useMemo(() => sliceRange(daily, weekly, range), [daily, weekly, range]);
  const groups = useMemo(
    () => groupEvents(events, slice.points, slice.granularity), [events, slice],
  );
  const newsDots = groups.filter((g) => g.kind === "news").length;
  const ticks = useMemo(
    () => spikeTimes(spikes, slice.points, slice.granularity), [spikes, slice],
  );
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Line"> | null>(null);
  const dots = useRef<EventDots | null>(null);
  const spikeLayer = useRef<SpikeTicks | null>(null);
  const groupsRef = useRef(groups);
  const weeklyRef = useRef(slice.granularity === "weekly");
  const closePopover = useCallback(() => {
    setPopover(null);
    container.current?.focus();
  }, []);

  // Test hook and debugging aid: where each dot is drawn (pixels within the chart).
  const publishDots = useCallback(() => {
    requestAnimationFrame(() => {
      if (!container.current || !dots.current) return;
      container.current.dataset.dots = JSON.stringify(
        dots.current.positions().map((p) => ({
          times: p.times, count: p.count, x: Math.round(p.x), y: Math.round(p.y), kind: p.kind,
        })),
      );
      container.current.dataset.spikes = JSON.stringify(
        spikeLayer.current?.positions().map((p) => ({ time: p.time, x: Math.round(p.x) })) ?? [],
      );
    });
  }, []);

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
    const d = new EventDots(dotColors());
    s.attachPrimitive(d);
    const k = new SpikeTicks(cssVar("--spike-tick"));
    s.attachPrimitive(k);
    const onClick = (p: MouseEventParams<Time>) => {
      if (!p.point || !container.current) return;
      const positions = d.positions();
      const hit = typeof p.hoveredObjectId === "string" ? p.hoveredObjectId : null;
      const dot = (hit && positions.find((q) => q.id === hit)) || nearestDot(positions, p.point.x, 14);
      if (!dot) return;
      // Both colors on the dot's points (news and filings on the same day belong together).
      const width = container.current.clientWidth;
      setPopover({
        times: dot.times, weekly: weeklyRef.current, events: eventsAt(groupsRef.current, dot.times),
        left: Math.max(8, Math.min(p.point.x - POPOVER_WIDTH / 2, width - POPOVER_WIDTH - 8)),
        top: p.point.y + 16,
      });
    };
    c.subscribeClick(onClick);
    const onRangeChange = () => publishDots();
    c.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);
    const onMove = (p: MouseEventParams<Time>) => {
      const d = p.time ? p.seriesData.get(s) : undefined;
      setHover(d && "value" in d ? [String(p.time), d.value as number] : null);
    };
    c.subscribeCrosshairMove(onMove);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => {
      c.applyOptions(themeOptions());
      s.applyOptions({ color: cssVar("--series-1") });
      d.setColors(dotColors());
      k.setColor(cssVar("--spike-tick"));
    };
    media.addEventListener("change", onTheme);
    chart.current = c;
    series.current = s;
    dots.current = d;
    spikeLayer.current = k;
    return () => {
      media.removeEventListener("change", onTheme);
      c.unsubscribeCrosshairMove(onMove);
      c.unsubscribeClick(onClick);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      c.remove();
      chart.current = null;
      series.current = null;
      dots.current = null;
      spikeLayer.current = null;
    };
  }, [publishDots]);

  // Show the selected range.
  useEffect(() => {
    if (!series.current || !chart.current) return;
    series.current.setData(slice.points.map(([time, value]) => ({ time, value })));
    // Headroom above the line for the dots.
    series.current.priceScale().applyOptions({
      scaleMargins: { top: groups.length ? 0.16 : 0.1, bottom: 0.1 },
    });
    dots.current?.setData(groups, slice.points);
    spikeLayer.current?.setData(ticks);
    groupsRef.current = groups;
    weeklyRef.current = slice.granularity === "weekly";
    setPopover(null);
    chart.current.timeScale().fitContent();
    publishDots();
  }, [slice, groups, ticks, publishDots]);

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

      <div className={styles.chartWrap}>
        <div
          ref={container}
          className={styles.chart}
          data-testid="price-chart"
          data-range={range}
          data-points={slice.points.length}
          data-granularity={slice.granularity}
          data-dot-count={groups.length}
          data-news-dot-count={newsDots}
          data-spike-count={ticks.length}
          tabIndex={-1}
          role="img"
          aria-label={
            (slice.from && slice.to
              ? `${ticker} closing price from ${formatDate(slice.from)} to ${formatDate(slice.to)}, ` +
                `${formatPercent(slice.change)} over the period`
              : `${ticker}: no price data`) +
            (groups.length
              ? `. ${groups.length - newsDots} yellow dots mark SEC filings and ${newsDots} red dots` +
                " mark news; they are listed under News and filings."
              : "") +
            (ticks.length ? `. ${ticks.length} grey ticks mark volume spikes, listed under Analytics.` : "")
          }
        />
        {popover && <EventPopover state={popover} onClose={closePopover} />}
      </div>
      {(groups.length > 0 || ticks.length > 0) && (
        <p className={styles.legend} data-testid="chart-legend">
          {groups.length > newsDots && (
            <span className={styles.legendItem}>
              <span className={styles.legendDot} aria-hidden="true" /> SEC filing
            </span>
          )}
          {newsDots > 0 && (
            <span className={styles.legendItem} data-testid="news-legend">
              <span className={styles.legendNews} aria-hidden="true" /> News
            </span>
          )}
          {groups.length > 0 && (
            <span className="muted"> · a number counts events on the same
              {slice.granularity === "weekly" ? " week" : " day"}; click a dot for details</span>
          )}
          {ticks.length > 0 && (
            <span className={styles.legendSpikeItem} data-testid="spike-legend">
              <span className={styles.legendSpike} aria-hidden="true" /> Volume spike
            </span>
          )}
        </p>
      )}
      {newsFrom && (
        <p className={styles.note} data-testid="news-from">
          News available from {formatDate(newsFrom)}.
        </p>
      )}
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
