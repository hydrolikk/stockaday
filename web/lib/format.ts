// Number and date formatting. Tabular figures are set in CSS (font-variant-numeric).

const usd = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2,
});

export function formatPrice(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "—" : usd.format(v);
}

/** 312400000000 -> "312.4B", 15074500 -> "15.1M", 9500 -> "9,500". */
export function formatCompact(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  const units: [number, string][] = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [size, suffix] of units) {
    if (abs >= size && suffix !== "K") return `${(v / size).toFixed(1)}${suffix}`;
  }
  return Math.round(v).toLocaleString("en-US");
}

/** 0.0321 -> "+3.21%", -0.005 -> "−0.50%" (true minus sign). */
export function formatPercent(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const s = (Math.abs(v) * 100).toFixed(digits);
  if (Number(s) === 0) return `${s}%`;
  return `${v > 0 ? "+" : "−"}${s}%`;
}

/** "2026-12-11" -> "11 Dec 2026" (dates are session dates; no time-zone shifting). */
export function formatDate(iso: string): string {
  return `${formatDay(iso)} ${Number(iso.split("-")[0])}`;
}

/** "2026-12-11" -> "11 Dec", for a day whose year is plain. */
function formatDay(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov",
    "Dec"][m - 1];
  return `${d} ${month}`;
}

const etParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", year: "numeric", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit", hour12: true,
});

/** "2026-10-27T10:58:13Z" -> "27 Oct 2026, 6:58 AM ET" (New York time, DST-aware). */
export function formatEventTime(iso: string): string {
  const p = Object.fromEntries(etParts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod} ET`;
}

/** 4301902335 -> "4.30B" (share counts: two decimals). */
export function formatShares(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  return Math.round(v).toLocaleString("en-US");
}

/** How long ago a time in milliseconds was: "just now", "35 min ago", "5 h ago", "3 days ago". */
export function formatAgo(ms: number, now = Date.now()): string {
  const mins = Math.round((now - ms) / 60_000);
  if (mins < 2) return "just now";
  if (mins < 120) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}
