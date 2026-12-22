"use client";

// The frame of the members' charts that are not over time (SPEC §6.7): drawn at the size it
// takes, with the price chart's axis on the right, hairlines, crosshair and axis labels.
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { linear, niceTicks } from "@/lib/analytics";
import styles from "./Plot.module.css";

const RIGHT = 52, BOTTOM = 28, TOP = 10, NAME = 16; // NAME: extra room for an axis's name

export type Scales = {
  x: (v: number) => number; y: (v: number) => number;
  left: number; right: number; top: number; bottom: number; // the drawing area, in pixels
};

function Pill({ x, y, text, center }: { x: number; y: number; text: string; center?: boolean }) {
  const w = text.length * 6.8 + 12;
  const left = center ? x - w / 2 : x;
  return (
    <g>
      <rect x={left} y={y - 10} width={w} height={20} rx={2} className={styles.pill} />
      <text x={left + w / 2} y={y} dy="0.35em" textAnchor="middle" className={styles.pillText}>{text}</text>
    </g>
  );
}

export function Plot({
  testId, label, x: [x0, x1], y: [y0, y1], formatX, formatY, names, yTicks = 5, cursor, onPoint, children,
}: {
  testId: string; label: string; x: [number, number]; y: [number, number];
  formatX: (v: number) => string; formatY: (v: number) => string;
  names?: { x: string; y: string }; yTicks?: number;
  cursor: { x: number; y: number; xText: string; yText: string } | null; // where the crosshair is
  onPoint: (at: { px: number; py: number; s: Scales } | null) => void;
  children: (s: Scales, cross: ReactNode) => ReactNode; // the crosshair's lines, to draw under the names
}) {
  const box = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({
      width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height),
    }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const right = width - RIGHT, bottom = height - BOTTOM - (names ? NAME : 0), top = TOP + (names ? NAME : 0);
  const s: Scales = {
    x: linear(x0, x1, 0, right), y: linear(y0, y1, bottom, top), left: 0, right, top, bottom,
  };
  const inside = (lo: number, hi: number) => (v: number) => v >= lo && v <= hi;
  const xs = niceTicks(x0, x1, Math.max(4, Math.round(width / 110))).filter(inside(x0, x1));
  const ys = niceTicks(y0, y1, yTicks).filter(inside(y0, y1));
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    onPoint(px <= right && py <= bottom ? { px, py, s } : null);
  };
  return (
    <div ref={box} className={styles.plot}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} data-testid={testId}
          onPointerMove={move} onPointerDown={move} onPointerLeave={() => onPoint(null)}>
          <g aria-hidden="true">
            {ys.map((v) => (
              <g key={v}>
                <line x1={0} x2={right} y1={Math.round(s.y(v)) + 0.5} y2={Math.round(s.y(v)) + 0.5}
                  className={v === 0 ? styles.zero : styles.grid} />
                <text x={right + 8} y={s.y(v)} dy="0.35em" className={styles.tick}>{formatY(v)}</text>
              </g>
            ))}
            {names && (
              <>
                <text x={width} y={12} textAnchor="end" className={styles.note}>{names.y}</text>
                <text x={right / 2} y={height - 2} textAnchor="middle" className={styles.note}>{names.x}</text>
              </>
            )}
            {xs.map((v) => {
              const half = formatX(v).length * 3.4;
              if (s.x(v) < half || s.x(v) > right - half) return null; // would be cut at the edge
              return (
                <text key={v} x={s.x(v)} y={bottom + 19} textAnchor="middle" className={styles.tick}>
                  {formatX(v)}
                </text>
              );
            })}
          </g>
          {children(s, cursor && (
            <g aria-hidden="true">
              <line x1={s.x(cursor.x)} x2={s.x(cursor.x)} y1={0} y2={bottom} className={styles.cross} />
              <line x1={0} x2={right} y1={s.y(cursor.y)} y2={s.y(cursor.y)} className={styles.cross} />
            </g>
          ))}
          {cursor && (
            <g aria-hidden="true" data-testid={`${testId}-cursor`}>
              <Pill x={right} y={s.y(cursor.y)} text={cursor.yText} />
              <Pill x={Math.max(cursor.xText.length * 3.4 + 6, Math.min(right, s.x(cursor.x)))}
                y={bottom + 15} text={cursor.xText} center />
            </g>
          )}
        </svg>
      )}
    </div>
  );
}
