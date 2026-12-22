// The one line under the company's name (SPEC §5.3): what it does, before the reader is asked to
// vote. The summary job writes one (stock_summaries.tagline, SPEC §6.5); a summary written before it
// did gives the start of its first sentence. Pure, unit-tested.

/** The longest line cut from a summary: about two rows on a phone. */
export const INTRO_MAX = 110;

export function introLine(summary: { tagline: string | null; business: string } | null): string | null {
  if (!summary) return null;
  if (summary.tagline?.trim()) return summary.tagline.trim();
  const text = summary.business.trim();
  if (!text) return null;
  // A sentence ends at a full stop followed by a capital, not at the "Inc." of a name.
  const end = text.search(/(?<!\b(?:Inc|Corp|Co|Ltd|Cos|U\.S|St|No))\.\s+(?=[A-Z])/);
  const sentence = end === -1 ? text : text.slice(0, end + 1);
  if (sentence.length <= INTRO_MAX) return sentence;
  const cut = sentence.slice(0, INTRO_MAX + 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:–—-]+$/, "")}…`;
}
