"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BaselineSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries,
  createChart, type SeriesType,
  type IChartApi, type ISeriesApi, type MouseEventParams, type Time,
} from "lightweight-charts";
import { EventDots, type DotColors } from "@/components/chart/eventDots";
import { EventPopover, type PopoverState } from "@/components/EventPopover";
import { spikeTimes } from "@/lib/analytics";
import {
  CHART_TYPES, CHART_TYPE_HELP, CHART_TYPE_LABELS, type ChartType, DEFAULT_CHART_TYPE, candles,
  dotAnchors, isChartType,
} from "@/lib/chartTypes";
import { type ChartEvent, eventsAt, groupEvents, nearestDot } from "@/lib/events";
import { formatCompact, formatDate, formatPercent, formatPrice } from "@/lib/format";
import { THEME_EVENT } from "@/lib/theme";
import { DEFAULT_RANGE, RANGES, RANGE_LABELS, sliceRange, type Point, type Range } from "@/lib/ranges";
import styles from "./PriceChart.module.css";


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
const CHART_TYPE_KEY = "stockaday.chartType"; // the last view picked, kept in this browser

/** The price series for a view, with its theme colors (SPEC §5.3). */
function addPriceSeries(c: IChartApi, type: ChartType): ISeriesApi<SeriesType> {
  const common = {
    priceLineVisible: false, lastValueVisible: true,
    priceFormat: { type: "price" as const, precision: 2, minMove: 0.01 },
  };
  if (type === "candles") {
    return c.addSeries(CandlestickSeries, {
      ...common, borderVisible: false,
      upColor: cssVar("--gain"), downColor: cssVar("--loss"),
      wickUpColor: cssVar("--gain"), wickDownColor: cssVar("--loss"),
    });
  }
  if (type === "gainloss") {
    return c.addSeries(BaselineSeries, {
      ...common, lineWidth: 2, crosshairMarkerRadius: 4,
      topLineColor: cssVar("--gain"), topFillColor1: cssVar("--gain-fill"),
      topFillColor2: "rgba(0, 0, 0, 0)",
      bottomLineColor: cssVar("--loss"), bottomFillColor1: "rgba(0, 0, 0, 0)",
      bottomFillColor2: cssVar("--loss-fill"),
    });
  }
  return c.addSeries(LineSeries, {
    ...common, color: cssVar("--series-1"), lineWidth: 2, crosshairMarkerRadius: 4,
  });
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

export function PriceChart({ ticker, daily, weekly, events, spikes = [] }: {
  ticker: string; daily: Point[]; weekly: Point[]; events: ChartEvent[];
  spikes?: string[]; // volume-spike sessions (SPEC §6.3 metric 5)
}) {
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const [chartType, setChartTypeState] = useState<ChartType>(DEFAULT_CHART_TYPE);
  const setChartType = useCallback((t: ChartType) => {
    setChartTypeState(t);
    try { localStorage.setItem(CHART_TYPE_KEY, t); } catch { /* storage off: still switches */ }
  }, []);
  // The view picked last time, after hydration (the server renders the default, so reading
  // storage during render would not match its HTML).
  useEffect(() => {
    try {
      const saved = localStorage.getItem(CHART_TYPE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one sync from storage
      if (isChartType(saved)) setChartTypeState(saved);
    } catch { /* storage off */ }
  }, []);
  const [hover, setHover] = useState<Point | null>(null);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [themeTick, setThemeTick] = useState(0); // redraws the volume colors on a theme change
  const volumeColors = useRef<{ bar: string; spike: string } | null>(null);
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
  const series = useRef<ISeriesApi<SeriesType> | null>(null);
  const seriesKey = useRef<string>(""); // the view and theme the price series was made for
  const dots = useRef<EventDots | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const groupsRef = useRef(groups);
  const weeklyRef = useRef(slice.granularity === "weekly");
  const viewRef = useRef(""); // the range and chart type the drawn dots belong to
  const closePopover = useCallback(() => {
    setPopover(null);
    container.current?.focus();
  }, []);

  // Test hook and debugging aid: where each dot is drawn (pixels within the chart).
  const publishDots = useCallback(() => {
    requestAnimationFrame(() => {
      if (!container.current || !dots.current) return;
      container.current.dataset.dotsView = viewRef.current;
      container.current.dataset.dots = JSON.stringify(
        dots.current.positions().map((p) => ({
          times: p.times, count: p.count, x: Math.round(p.x), y: Math.round(p.y), kind: p.kind,
        })),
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
    // Volume bars along the bottom fifth, on their own hidden scale (SPEC §5.3).
    const v = c.addSeries(HistogramSeries, {
      priceScaleId: "", priceFormat: { type: "volume" },
      lastValueVisible: false, priceLineVisible: false,
    });
    v.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    const onClick = (p: MouseEventParams<Time>) => {
      if (!p.point || !container.current) return;
      const positions = dots.current?.positions() ?? [];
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
      const d = p.time && series.current ? p.seriesData.get(series.current) : undefined;
      const b = p.time ? p.seriesData.get(v) : undefined;
      const vol = b && "value" in b ? b.value as number : undefined;
      if (d && "close" in d) {
        const k = d as unknown as { close: number; open: number; high: number; low: number };
        setHover([String(p.time), k.close, vol, k.open, k.high, k.low]);
      }
      else if (d && "value" in d) setHover([String(p.time), d.value as number, vol]);
      else setHover(null);
    };
    c.subscribeCrosshairMove(onMove);
    const onTheme = () => {
      c.applyOptions(themeOptions());
      volumeColors.current = { bar: cssVar("--volume-bar"), spike: cssVar("--volume-spike") };
      setThemeTick((n) => n + 1);
    };
    window.addEventListener(THEME_EVENT, onTheme); // the header's theme picker (lib/theme.ts)
    chart.current = c;
    volume.current = v;
    return () => {
      window.removeEventListener(THEME_EVENT, onTheme);
      c.unsubscribeCrosshairMove(onMove);
      c.unsubscribeClick(onClick);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      c.remove();
      chart.current = null;
      series.current = null;
      dots.current = null;
      volume.current = null;
    };
  }, [publishDots]);

  // Show the selected range in the selected view. The price series is made again when the
  // view or the theme changes; it is added after the volume bars, so it draws above them.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const key = `${chartType}:${themeTick}`;
    if (!series.current || seriesKey.current !== key) {
      if (series.current) c.removeSeries(series.current);
      const s = addPriceSeries(c, chartType);
      const d = new EventDots(dotColors());
      s.attachPrimitive(d);
      series.current = s;
      dots.current = d;
      seriesKey.current = key;
    }
    const s = series.current;
    if (chartType === "candles") {
      s.setData(candles(slice.points));
    } else {
      s.setData(slice.points.map(([time, value]) => ({ time, value })));
    }
    if (chartType === "gainloss" && slice.points.length) {
      s.applyOptions({ baseValue: { type: "price", price: slice.points[0][1] } });
    }
    // Headroom above the line for the dots.
    s.priceScale().applyOptions({
      scaleMargins: { top: groups.length ? 0.16 : 0.1, bottom: 0.1 },
    });
    dots.current?.setData(groups, dotAnchors(chartType, slice.points));
    volumeColors.current ??= { bar: cssVar("--volume-bar"), spike: cssVar("--volume-spike") };
    const { bar, spike } = volumeColors.current;
    const spikeSet = new Set(ticks);
    volume.current?.setData(slice.points.filter((q) => q[2] != null).map(([time, , vol]) => ({
      time, value: vol!, color: spikeSet.has(time) ? spike : bar,
    })));
    groupsRef.current = groups;
    weeklyRef.current = slice.granularity === "weekly";
    viewRef.current = `${range}|${chartType}`;
    setPopover(null);
    c.timeScale().fitContent();
    publishDots();
  }, [slice, groups, ticks, publishDots, themeTick, chartType, range]);

  const shown = hover ?? slice.points[slice.points.length - 1] ?? null;

  return (
    <section className="card section" aria-labelledby="chart-title">
      <div className={styles.toolbar}>
        <h2 id="chart-title" className="section-title" style={{ margin: 0 }}>
          Price <span className="visually-hidden">history of {ticker}</span>
        </h2>
        <div className={styles.controls}>
          <div role="group" aria-label="Chart type" className={styles.ranges} data-testid="chart-types">
            {CHART_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className={styles.range}
                aria-pressed={t === chartType}
                title={CHART_TYPE_HELP[t]}
                onClick={() => setChartType(t)}
              >
                {CHART_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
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
      </div>

      <div className={styles.readout} aria-live="polite">
        {shown ? (
          <>
            <span className={`num ${styles.value}`}>{formatPrice(shown[1])}</span>
            <span className={styles.date}>
              {slice.granularity === "weekly" ? "Week ending " : ""}{formatDate(shown[0])}
            </span>
            {chartType === "candles" && shown[3] != null && (
              <span className={`num ${styles.date}`} data-testid="readout-ohlc">
                O {formatPrice(shown[3])} · H {formatPrice(shown[4])} · L {formatPrice(shown[5])}
              </span>
            )}
            {shown[2] != null && (
              <span className={styles.date} data-testid="readout-volume">
                Vol <span className="num">{formatCompact(shown[2])}</span>
              </span>
            )}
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
          data-chart-type={chartType}
          data-view={`${range}|${chartType}`}
          data-points={slice.points.length}
          data-granularity={slice.granularity}
          data-dot-count={groups.length}
          data-news-dot-count={newsDots}
          data-spike-count={ticks.length}
          data-volume-bars={slice.points.filter((q) => q[2] != null).length}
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
            ". Grey bars along the bottom show the volume traded" +
            (ticks.length ? `; ${ticks.length} orange bars mark volume spikes, listed under Analytics.` : ".")
          }
        />
        {popover && <EventPopover state={popover} onClose={closePopover} />}
      </div>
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
        <span className={styles.legendItem}>
          <span className={styles.legendVolume} aria-hidden="true" /> Volume
        </span>
        {ticks.length > 0 && (
          <span className={styles.legendItem} data-testid="spike-legend">
            <span className={styles.legendSpike} aria-hidden="true" /> Volume spike
          </span>
        )}
      </p>
    </section>
  );
}
