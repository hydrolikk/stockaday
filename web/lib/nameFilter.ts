// The word filter for names other people see (SPEC §5.11): leaderboard names and private
// leaderboard names. English and French slurs, insults and vulgar words. Pure and tested; only the
// server loads it. It aims at the obvious cases without refusing harmless names (Scunthorpe,
// Therapist, Yamashita): what it misses, players can report.

/** Refused wherever they stand in a word. */
const ANYWHERE = [
  "fuck", "fvck", "phuck", "motherf", "shit", "cunt", "bitch", "biatch", "whore", "asshole", "arsehole", "dumbass",
  "jackass", "dickhead", "cocksuck", "blowjob", "handjob", "gangbang", "porn", "penis", "vagina", "dildo", "hentai",
  "jizz", "masturbat", "nigger", "nigga", "faggot", "wetback", "towelhead", "raghead", "chingchong", "hitler",
  "pedophil", "paedophil",
  "encule", "connard", "connasse", "salope", "putain", "couille", "bougnoul", "petasse",
];

/** Refused only as a whole word, with or without a plural s: inside a word they are often harmless. */
const WORDS = [
  "fuk", "fck", "fuking", "ass", "asses", "arse", "bastard", "piss", "pissed", "prick", "dick", "cock", "cum", "tits",
  "titties", "boob", "twat", "wank", "wanker", "slut", "slutty", "pussy", "pussies", "anal", "anus", "semen", "sex",
  "milf", "orgy", "orgies", "incest", "rape", "raper", "rapist", "raping", "pedo", "paedo", "fag", "tranny", "trannies",
  "retard", "retarded", "nig", "kike", "coon", "gook", "spic", "chink", "paki", "jap", "beaner", "nazi", "neonazi",
  "kkk", "kys", "1488",
  "pute", "merde", "emmerde", "nique", "niquer", "negre", "negresse", "youpin", "bamboula", "bicot", "pede", "tapette",
  "tarlouze", "gouine",
];

/** Harmless words with a refused one inside. */
const HARMLESS = /scunthorpe|shii?take|mishit|kushite|shita$|snigger|penistone|salopette/g;

/** The word's letters, each of them once or more: "shit" also finds "shiiit", "ass" not "as". */
const stretched = (word: string) => word.replace(/(.)\1*/g, (run, letter: string) => `${letter}{${run.length},}`);

const anywhere = new RegExp(ANYWHERE.map(stretched).join("|"));
const whole = new RegExp(`^(?:${WORDS.map(stretched).join("|")})s*$`);

const LOOKALIKE: Record<string, string> = { "0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "!": "i" };

/** The ways to read a word: its digits as letters (1 is an i or an l), or as a number stuck to it. */
function readings(word: string): string[] {
  if (/^\d+$/.test(word)) return [word];
  const letters = word.replace(/[034578!]/g, (c) => LOOKALIKE[c]);
  return [letters.replace(/1/g, "i"), letters.replace(/1/g, "l"), word.replace(/^\d+|\d+$/g, "")];
}

/** Whether a name has a word we do not show on the site. */
export function isOffensive(name: string): boolean {
  const words = name
    .replace(/([a-z]{2})(?=[A-Z][a-z])/g, "$1 ") // SmartName is two words; fUnNy is one
    .toLowerCase()
    .replace(/[^a-z0-9!]+/g, " ")
    .replace(/(?<![^ ])[^ ](?: [^ ](?![^ ])){2,}/g, (spelled) => spelled.replaceAll(" ", "")) // s p e l l e d out
    .split(" ");
  return words.flatMap(readings).some((w) => whole.test(w) || anywhere.test(w.replace(HARMLESS, " ")));
}
