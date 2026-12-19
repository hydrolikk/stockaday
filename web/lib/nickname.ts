// Leaderboard names (SPEC §5.11). Pure, so unit tests can load it. The database checks the same
// pattern and keeps names unique regardless of case.

export const NICKNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]{1,18}[A-Za-z0-9]$/;

// Names that would pass for the site, its staff or someone's default name.
const RESERVED = /^(admin|administrator|moderator|mod|staff|support|official|stockaday|stock ?a ?day|system|root|null|undefined|anonymous)$/i;
const DEFAULT_LIKE = /^player[ _-]*\d+$/i;

/** The name as shown: the nickname, or "Player <n>" until one is set. */
export function displayName(nickname: string | null, playerNo: number | string): string {
  return nickname ?? `Player ${playerNo}`;
}

/** Trims and squeezes spaces; returns the cleaned name or an error message. */
export function checkNickname(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length < 3 || value.length > 20) return { ok: false, error: "Use 3 to 20 characters." };
  if (!NICKNAME_PATTERN.test(value)) {
    return { ok: false, error: "Use letters, digits, spaces, - and _, starting and ending with a letter or digit." };
  }
  if (RESERVED.test(value) || DEFAULT_LIKE.test(value)) return { ok: false, error: "That name is reserved. Pick another." };
  return { ok: true, value };
}
