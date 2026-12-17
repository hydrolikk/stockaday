// The two sector cells in Key stats (SPEC §5.3): ours, from the SEC industry code (SIC), which
// the sector index and medians use; and Yahoo Finance's own classification, shown alongside.
// Pure, unit-tested.
import type { StatCell } from "@/lib/fundamentals";

export interface SectorInputs {
  sicCode: number | null;
  sicDescription: string | null;
  yahooSector: string | null;
  yahooIndustry: string | null;
}

export function sectorCells(sector: string | null, c: SectorInputs): { sec: StatCell; yahoo: StatCell } {
  const sic = c.sicCode != null
    ? `SIC ${c.sicCode}${c.sicDescription ? ` · ${c.sicDescription}` : ""}`
    : undefined;
  let secNote: string;
  if (sector == null) secNote = "Not fetched from SEC yet.";
  else if (sector === "Unclassified") {
    secNote = `No sector: the company's SEC industry code${sic ? ` (${sic})` : ""} maps to none.`;
  } else {
    secNote = `From the company's SEC industry code${sic ? ` (${sic})` : " (SIC)"}. `
      + "The sector index and sector medians on this page use it.";
  }
  const sec: StatCell = { value: sector ?? "—", reason: sic, note: secNote };

  const yahoo: StatCell = c.yahooSector
    ? {
        value: c.yahooSector, reason: c.yahooIndustry ?? undefined,
        note: "Yahoo Finance's sector and industry (Morningstar's classification, close to "
          + "GICS but not GICS). Shown for comparison only.",
      }
    : { value: "—", note: "Not fetched from Yahoo Finance yet." };
  return { sec, yahoo };
}
