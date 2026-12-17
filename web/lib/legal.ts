// Who runs the site and how to reach them, for the legal pages (SPEC §5.8). They come from the
// environment so no personal details sit in the public repository.
export const LEGAL_UPDATED = "2026-12-17";

export interface LegalInfo {
  /** The person or company that runs the site. */
  operator: string;
  /** Where to write about accounts, privacy or these terms; null hides the address. */
  contact: string | null;
  /** The law that governs the terms, e.g. "the Province of Quebec, Canada"; null leaves it out. */
  jurisdiction: string | null;
}

export function legalInfo(): LegalInfo {
  return {
    operator: process.env.LEGAL_NAME?.trim() || "the operator of Ticker of the Day",
    contact: process.env.CONTACT_EMAIL?.trim() || null,
    jurisdiction: process.env.LEGAL_JURISDICTION?.trim() || null,
  };
}
