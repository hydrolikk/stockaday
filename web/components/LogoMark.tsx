// The Stock A Day mark (logo concept C, "candle sunrise"): red candlesticks rising toward a
// yellow sun on the horizon. Colours come from --logo-red and --logo-yellow, set per theme in
// globals.css. app/icon.svg holds the same drawing with fixed colours for the browser tab.
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <path d="M14.5 27.5A8.25 8.25 0 0 1 31 27.5Z" fill="var(--logo-yellow)" />
      <g fill="var(--logo-red)">
        <rect x="1.5" y="20" width="4.4" height="7.5" rx="1" />
        <rect x="3" y="17" width="1.4" height="10.5" rx="0.7" />
        <rect x="7.7" y="14.5" width="4.4" height="13" rx="1" />
        <rect x="9.2" y="11" width="1.4" height="16.5" rx="0.7" />
        <rect x="13.9" y="8" width="4.4" height="19.5" rx="1" />
        <rect x="15.4" y="3.5" width="1.4" height="24" rx="0.7" />
        <rect x="1" y="27.5" width="30" height="2" rx="1" />
      </g>
    </svg>
  );
}

/** The mark with the wordmark beside it: "stockaday." in heavy italic, the "a" between "stock"
 *  and "day" in the logo's red and the full stop in its yellow (SPEC §5.4). */
export function Logo({ className, markClassName, nameClassName }: {
  className?: string; markClassName?: string; nameClassName?: string;
}) {
  return (
    <span className={className}>
      <LogoMark className={markClassName} />
      <span className={nameClassName} data-wordmark
        style={{ fontFamily: "var(--font-system)", fontStyle: "italic", fontWeight: 800, letterSpacing: "-0.03em" }}>
        stock<span style={{ color: "var(--logo-red)" }}>a</span>day<span style={{ color: "var(--logo-yellow)" }}>.</span>
      </span>
    </span>
  );
}
