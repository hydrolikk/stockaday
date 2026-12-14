// Volume spikes (SPEC §6.3 metric 5) drawn as small grey ticks along the bottom of the price
// chart, as a series primitive so they move with pan and zoom.
import type {
  IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive,
  SeriesAttachedParameter, Time,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";

const TICK_HEIGHT = 8;
const TICK_WIDTH = 2;
const BOTTOM_GAP = 3;

export class SpikeTicks implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private times: string[] = [];
  private readonly view: IPrimitivePaneView;

  constructor(private color: string) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    this.view = { zOrder: () => "bottom", renderer: () => renderer };
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart as IChartApi;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }

  setData(times: string[]): void {
    this.times = times;
    this.requestUpdate?.();
  }

  setColor(color: string): void {
    this.color = color;
    this.requestUpdate?.();
  }

  /** x of each tick in pixels within the pane (ticks off screen are left out). */
  positions(): { time: string; x: number }[] {
    if (!this.chart) return [];
    const ts = this.chart.timeScale();
    const out: { time: string; x: number }[] = [];
    for (const t of this.times) {
      const x = ts.timeToCoordinate(t as Time);
      if (x != null) out.push({ time: t, x });
    }
    return out;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const xs = this.positions();
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.fillStyle = this.color;
      const y = mediaSize.height - BOTTOM_GAP - TICK_HEIGHT;
      for (const { x } of xs) {
        ctx.beginPath();
        ctx.roundRect(x - TICK_WIDTH / 2, y, TICK_WIDTH, TICK_HEIGHT, 1);
        ctx.fill();
      }
    });
  }
}
