// Rules for the admin's user tools (SPEC §5.6). Pure, unit-tested.
import { MAX_LEVEL, levelStart } from "./xp";

export const TITLE_MAX = 40;
export const REASON_MAX = 200;

/** A custom title: trimmed, spaces squeezed, 1 to 40 characters; empty clears it. */
export function checkTitle(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const value = raw.replace(/\s+/g, " ").trim();
  if (!value) return { ok: true, value: null };
  if (value.length > TITLE_MAX) return { ok: false, error: `A title is at most ${TITLE_MAX} characters.` };
  if (/[<>]/.test(value)) return { ok: false, error: "A title cannot contain < or >." };
  return { ok: true, value };
}

/**
 * The XP adjustment that puts a player at the start of `level`, given the XP they have without
 * any adjustment. Null when the level is out of range.
 */
export function adjustmentFor(earnedXp: number, level: number): number | null {
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return null;
  return levelStart(level) - Math.max(0, earnedXp);
}

/** A suspension reason, at most 200 characters; empty means none given. */
export function checkReason(raw: string): string | null {
  const v = raw.replace(/\s+/g, " ").trim().slice(0, REASON_MAX);
  return v || null;
}
