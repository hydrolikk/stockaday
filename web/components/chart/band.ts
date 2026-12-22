// What stands behind a line (lightweight-charts series primitive): a shaded range, such as the
// likely range of the beta or the usual range of the P/E, and the names of the level lines, where
// the line leaves room for them. Drawn in the chart's own render loop, so it follows zoom.
import type {
  IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive,
  SeriesAttachedParameter, SeriesType, Time,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import { freeSpot } from "@/lib/labels";

export type BandRow = [time: string, low: number, high: number];

export type Level = { value: number; title: string };

export class Band implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private readonly view: IPrimitivePaneView;
  private spots: { width: number; at: { x: number; above: boolean }[] } | null = null;

  constructor(
    private readonly rows: BandRow[], private readonly levels: Level[],
    private readonly line: [time: string, value: number | null][],
    private readonly look: { range: string; text: string; font: string },
  ) {
    const renderer: IPrimitivePaneRenderer = { draw: (target) => this.draw(target) };
    this.view = { zOrder: () => "bottom", renderer: () => renderer };
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<SeriesType>;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const { chart, series } = this;
    if (!chart || !series) return;
    const pixels = (rows: [time: string, value: number | null][]) => rows.flatMap(([t, v]) => {
      const x = chart.timeScale().timeToCoordinate(t as Time);
      const y = v == null ? null : series.priceToCoordinate(v);
      return x == null || y == null ? [] : [[x, y] as [number, number]];
    });
    const low = pixels(this.rows.map((r) => [r[0], r[1]])), high = pixels(this.rows.map((r) => [r[0], r[2]]));
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width } }) => {
      const trace = (row: [number, number][]) => { for (const [x, y] of row) ctx.lineTo(x, y); };
      ctx.fillStyle = ctx.strokeStyle = this.look.range;
      ctx.beginPath();
      trace(high);
      trace([...low].reverse());
      ctx.globalAlpha = 0.1;
      ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      for (const row of [high, low]) {
        ctx.beginPath();
        trace(row);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = this.look.text;
      ctx.font = this.look.font;
      const ys = this.levels.map((l) => series.priceToCoordinate(l.value) ?? -99);
      if (this.spots?.width !== width) { // the names stay put while the reader zooms
        const line = pixels(this.line);
        this.spots = {
          width, at: this.levels.map((l, i) => freeSpot(line, ys[i], ctx.measureText(l.title).width, width)),
        };
      }
      this.spots.at.forEach(({ x, above }, i) => ctx.fillText(this.levels[i].title, x, ys[i] + (above ? -6 : 15)));
    });
  }
}
