// The look every lightweight-charts chart shares (SPEC §5.3): the price chart, and the members'
// market sensitivity and P/E charts. Browser only: colours come from the theme's CSS variables.
import {
  type ChartOptions, ColorType, CrosshairMode, type DeepPartial,
} from "lightweight-charts";

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** The site's font by its real names: a canvas does not understand "inherit". */
export function siteFont(): string {
  return getComputedStyle(document.body).fontFamily;
}

export function themeOptions() {
  return {
    layout: {
      background: { type: ColorType.Solid, color: "transparent" }, // open section: the page shows through
      textColor: cssVar("--text-secondary"),
    },
    grid: { vertLines: { visible: false }, horzLines: { color: cssVar("--grid") } },
    crosshair: {
      vertLine: { color: cssVar("--text-muted"), labelBackgroundColor: cssVar("--text-secondary") },
      horzLine: { color: cssVar("--text-muted"), labelBackgroundColor: cssVar("--text-secondary") },
    },
  };
}

/** Everything a new chart starts with. The mouse wheel scrolls the page, never the chart. */
export function chartOptions(): DeepPartial<ChartOptions> {
  const theme = themeOptions();
  return {
    autoSize: true,
    ...theme,
    layout: { ...theme.layout, attributionLogo: false, fontFamily: siteFont(), fontSize: 12 },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
    crosshair: { ...theme.crosshair, mode: CrosshairMode.Magnet },
    handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: false },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  };
}
