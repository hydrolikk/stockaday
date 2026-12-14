// Event dots drawn on the price chart as a series primitive (lightweight-charts v5).
//
// Built-in series markers draw their count label in the marker's own color (yellow text on
// white is ~2:1) and have no surface ring, so we draw the dots ourselves: in the chart's
// render loop, so they move with pan and zoom; with a 2px surface ring; counts in a text ink
// inside the dot; and a hit test, so the cursor shows a pointer and clicks know the dot.
// Dots of one color that would overlap at the current zoom merge into one dot with the summed
// count (e.g. an earnings 8-K and the 10-Q two sessions later, on the 1Y range); zooming in
// separates them again.
import type {
  IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive,
  PrimitiveHoveredItem, SeriesAttachedParameter, Time,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type { MarkerGroup } from "@/lib/events";

export interface DotColors {
  filing: string;
  news: string;
  ring: string;       // chart surface
  inkOnFiling: string; // count text inside a yellow dot
  inkOnNews: string;
}

export interface DotPosition {
  id: string;          // `${kind}:${first time}`
  kind: "filing" | "news";
  times: string[];     // chart points merged into this dot
  x: number;
  y: number;
  r: number;
  count: number;
}

const GAP_ABOVE_LINE = 14; // px between the price line and the lowest dot's center
const STACK_STEP = 18;     // px between stacked dots (news below, filing above)
const R_SINGLE = 5;
const R_COUNT = 8;

export class EventDots implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<"Line"> | null = null;
  private requestUpdate: (() => void) | null = null;
  private groups: MarkerGroup[] = [];
  private values = new Map<string, number>();
  private readonly view: IPrimitivePaneView;

  constructor(private colors: DotColors) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    this.view = { zOrder: () => "top", renderer: () => renderer };
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<"Line">;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }

  setData(groups: MarkerGroup[], points: [string, number][]): void {
    this.groups = groups;
    this.values = new Map(points);
    this.requestUpdate?.();
  }

  setColors(colors: DotColors): void {
    this.colors = colors;
    this.requestUpdate?.();
  }

  /** Where each dot is right now, in pixels within the pane. */
  positions(): DotPosition[] {
    if (!this.chart || !this.series) return [];
    const ts = this.chart.timeScale();
    const hasNews = new Set(this.groups.filter((g) => g.kind === "news").map((g) => g.time));
    const raw: DotPosition[] = [];
    for (const g of this.groups) {
      const x = ts.timeToCoordinate(g.time as Time);
      const v = this.values.get(g.time);
      const lineY = v == null ? null : this.series.priceToCoordinate(v);
      if (x == null || lineY == null) continue;
      // Stacked: a filing dot sits above a news dot on the same point (yellow above red).
      const level = g.kind === "filing" && hasNews.has(g.time) ? 1 : 0;
      const count = g.events.length;
      raw.push({
        id: g.id, kind: g.kind, times: [g.time], x, y: lineY - GAP_ABOVE_LINE - level * STACK_STEP,
        r: count > 1 ? R_COUNT : R_SINGLE, count,
      });
    }
    const out: DotPosition[] = [];
    for (const kind of ["news", "filing"] as const) {
      let cur: (DotPosition & { xs: number[] }) | null = null;
      for (const d of raw.filter((p) => p.kind === kind).sort((a, b) => a.x - b.x)) {
        if (cur && d.x - cur.xs[cur.xs.length - 1] < cur.r + d.r + 2) {
          cur.times.push(...d.times);
          cur.xs.push(d.x);
          cur.count += d.count;
          cur.r = R_COUNT;
          cur.y = Math.min(cur.y, d.y);
          cur.x = (cur.xs[0] + cur.xs[cur.xs.length - 1]) / 2;
        } else {
          if (cur) out.push(cur);
          cur = { ...d, times: [...d.times], xs: [d.x] };
        }
      }
      if (cur) out.push(cur);
    }
    return out.map(({ id, kind, times, x, y, r, count }) => ({
      id, kind, times, x, y: Math.max(r + 2, y), r, count,
    }));
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    let best: { id: string; d: number } | null = null;
    for (const p of this.positions()) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= p.r + 6 && (!best || d < best.d)) best = { id: p.id, d };
    }
    return best ? { externalId: best.id, zOrder: "top", cursorStyle: "pointer" } : null;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const positions = this.positions();
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "600 10px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      for (const p of positions) {
        const news = p.kind === "news";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = news ? this.colors.news : this.colors.filing;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = this.colors.ring;
        ctx.stroke();
        if (p.count > 1) {
          ctx.fillStyle = news ? this.colors.inkOnNews : this.colors.inkOnFiling;
          ctx.fillText(p.count > 99 ? "99+" : String(p.count), p.x, p.y + 0.5);
        }
      }
    });
  }
}
