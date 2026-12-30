// Private leaderboards (SPEC §5.11): the limits and the name rules. Pure, so unit tests and
// client components can load it. The database checks the same name pattern.

import { passesForTeam } from "./teamNames";

/** Members of one board, the owner included. */
export const MAX_MEMBERS = 500;
/** Boards owned by others that one player may be in. */
export const MAX_JOINED = 10;
/** Invitations a board may have waiting at once. */
export const MAX_PENDING_INVITES = 100;

export const BOARD_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _'.!&-]{1,38}[A-Za-z0-9!.]$/;
const SUPPORT = /\bsupport\b/i; // stricter than a player's name: a board can invite people

/** Trims and squeezes spaces; returns the cleaned name or an error message. */
export function checkBoardName(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length < 3 || value.length > 40) return { ok: false, error: "Use 3 to 40 characters." };
  if (!BOARD_NAME_PATTERN.test(value)) {
    return { ok: false, error: "Use letters, digits, spaces and - _ ' . ! &, starting with a letter or digit." };
  }
  if (passesForTeam(value) || SUPPORT.test(value)) return { ok: false, error: "That name would pass for the site. Pick another." };
  return { ok: true, value };
}

const CODE_CHARS = "abcdefghijkmnpqrstuvwxyz23456789"; // no 0/o, 1/l
export const JOIN_CODE_PATTERN = /^[a-z2-9]{12}$/;

/** A random join code: 12 characters, about 60 bits. */
export function newJoinCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(12), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
}
