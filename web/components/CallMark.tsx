import type { Direction } from "@/lib/votes";

// A call, Up or Down, drawn with the logo's candles (LogoMark.tsx): three that climb, or the same
// three falling (SPEC §5.11). Its colour is the text's; the word is always written beside it.
const CANDLES = [{ x: 5.6, top: 13.2 }, { x: 10.3, top: 10 }, { x: 15, top: 6.8 }]; // on a grid of 24
const FOOT = 17.6;

export function CallMark({ direction, size }: { direction: Direction; size: number }) {
  return (
    <svg
      viewBox="4.5 4.5 15 15" width={size} height={size} fill="currentColor"
      aria-hidden="true" focusable="false" data-call={direction}
    >
      <g transform={direction === "down" ? "translate(24 0) scale(-1 1)" : undefined}>
        {CANDLES.map(({ x, top }) => (
          <g key={x}>
            <rect x={x} y={top} width="3.5" height={FOOT - top} rx="0.6" />
            <rect x={x + 1.15} y={top - 1.9} width="1.2" height="4" rx="0.6" />
          </g>
        ))}
      </g>
    </svg>
  );
}
