"use client";

// A value over time in the price chart's own style (SPEC §6.7): the same engine, axis, crosshair
// and readout. A line, a shaded range behind it and level lines labelled on the axis.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  LineSeries, LineStyle, TickMarkType, createChart, type MouseEventParams, type Time,
} from "lightweight-charts";
import price from "@/components/PriceChart.module.css";
import { THEME_EVENT } from "@/lib/theme";
import { Band, type BandRow, type Level } from "./band";
import styles from "./Plot.module.css";
import { chartOptions, cssVar, siteFont } from "./theme";

export type HistoryPoint = [time: string, value: number | null];

/** Splits the line where it has no value, as the engine would draw straight across the gap. */
function runs(points: HistoryPoint[]): [string, number][][] {
  const out: [string, number][][] = [];
  let open = false;
  for (const [t, v] of points) {
    if (v == null) { open = false; continue; }
    if (!open) out.push([]);
    out[out.length - 1].push([t, v]);
    open = true;
  }
  return out;
}

export function HistoryChart({ testId, label, points, band, levels, range, digits, readout, legend }: {
  testId: string; label: string; points: HistoryPoint[]; band: BandRow[]; levels: Level[];
  range: [low: number, high: number]; // the axis; values beyond leave the chart at its edge
  digits: number;
  readout: (i: number) => ReactNode; // the row above the chart, for the point at i
  legend: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [theme, setTheme] = useState(0); // drawn again on a theme change
  const index = useMemo(() => new Map(points.map(([t], i) => [t, i])), [points]);
  const [low, high] = range;

  useEffect(() => {
    const onTheme = () => setTheme((n) => n + 1);
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, []);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const c = createChart(el, chartOptions());
    c.priceScale("right").applyOptions({ scaleMargins: { top: 0.05, bottom: 0.05 } });
    // Years and months only: over years, a lone day number says nothing. (null: the usual text.)
    c.applyOptions({ timeScale: { tickMarkFormatter: (_: Time, k: TickMarkType) => (k > TickMarkType.Month ? "" : null) } });
    const lines = runs(points);
    lines.forEach((run, k) => {
      const ends = run[run.length - 1][0] === points[points.length - 1][0];
      const s = c.addSeries(LineSeries, {
        color: cssVar("--series-1"), lineWidth: 2, crosshairMarkerRadius: 4,
        priceLineVisible: false, lastValueVisible: ends,
        priceFormat: { type: "price", precision: digits, minMove: 10 ** -digits },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: low, maxValue: high } }),
      });
      if (k > 0) {
        s.setData(run.map(([time, value]) => ({ time, value })));
        return;
      }
      // The first piece also holds the empty days, so the time axis keeps them.
      const mine = new Map(run);
      s.setData(points.map(([time]) => {
        const value = mine.get(time);
        return value == null ? { time } : { time, value };
      }));
      s.attachPrimitive(new Band(band, levels, points, {
        range: cssVar("--series-1"), text: cssVar("--text-secondary"), font: `12px ${siteFont()}`,
      }));
      for (const l of levels) {
        s.createPriceLine({
          price: l.value, title: "", color: cssVar("--text-muted"), lineWidth: 1,
          lineStyle: LineStyle.Dashed, axisLabelVisible: true,
          axisLabelColor: cssVar("--segment-thumb"), axisLabelTextColor: cssVar("--text-primary"),
        });
      }
    });
    const onMove = (p: MouseEventParams<Time>) =>
      setHover(p.time == null || !p.point ? null : index.get(String(p.time)) ?? null);
    c.subscribeCrosshairMove(onMove);
    c.timeScale().fitContent();
    return () => {
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
    };
  }, [points, band, levels, low, high, digits, index, theme]);

  return (
    <figure className={styles.figure}>
      <div className={price.readout}>{readout(hover ?? points.length - 1)}</div>
      <div ref={container} className={styles.plot} role="img" aria-label={label}
        data-testid={testId} data-points={points.length} />
      <figcaption className={price.legend}>{legend}</figcaption>
    </figure>
  );
}
