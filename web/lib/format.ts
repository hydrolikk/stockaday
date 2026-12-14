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
  const [y, m, d] = iso.split("-").map(Number);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov",
    "Dec"][m - 1];
  return `${d} ${month} ${y}`;
}
