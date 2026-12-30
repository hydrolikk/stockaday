// Names that would pass for the site or the people who run it (SPEC §5.11): "Admin1", "stock_a_day",
// "0fficial". Pure and tested. It aims at the obvious cases without refusing harmless names
// (Badminton, Stafford, Mad Minnie): what it misses, players can report.

/** The word as the eye reads it: look-alike digits and letters become one and the same letter. */
function look(text: string): string {
  const letters: Record<string, string> = { "0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b" };
  return text.toLowerCase().replace(/[034578]/g, (c) => letters[c]).replace(/[i1!]/g, "l").replace(/rn/g, "m");
}

const any = (words: string[]) => words.map(look).join("|");
const SITE = look("stockaday");
/** Refused at the start or the end of a word: SiteAdmin, Admin1, administrator. */
const EDGE = any(["admin", "moderator", "moderateur"]);
/** Refused as a word of the name. */
const WORD = any(["staff", "official", "officiel"]);
const word = new RegExp(`^(?:(?:${EDGE}).*|.*(?:${EDGE})s?|(?:${WORD})s?)$`);
/** Refused only as the whole name: "System Trader" and "Support Level" are fine. */
const whole = new RegExp(`^(?:${any([
  "admin", "moderator", "mod", "staff", "official", "support", "support team", "site support",
  "customer support", "system", "root", "null", "undefined", "anonymous",
].map((w) => w.replace(" ", "")))})s?$`);

/** A word as written, and without the number stuck to it. */
const readings = (w: string) => [look(w), look(w.replace(/^\d+|\d+$/g, ""))];

/** Whether a name would pass for the site, an admin, a moderator or its staff. */
export function passesForTeam(name: string): boolean {
  const joined = name.replace(/[^A-Za-z0-9]/g, "");
  if (look(joined).includes(SITE)) return true;
  const words = name
    .replace(/([a-z])(?=[A-Z][a-z])/g, "$1 ") // SiteAdmin is two words
    .split(/[^A-Za-z0-9!]+/)
    .filter(Boolean);
  return words.flatMap(readings).some((w) => word.test(w)) || readings(joined).some((w) => whole.test(w));
}
