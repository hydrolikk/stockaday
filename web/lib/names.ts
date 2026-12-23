// The symbol directory names securities, not companies:
// "Coca-Cola Company (The) Common Stock" -> "The Coca-Cola Company" (NYSE's file), and
// "Apple Inc. - Common Stock" -> "Apple Inc." (Nasdaq's, with the type after a dash).

const SECURITY_SUFFIX = new RegExp(
  "\\s+(?:(?:New |Series [A-Z] |Class [A-Z] |Non-Voting |Subordinate Voting )*" +
    "(?:Common Stock|Common Shares?|Ordinary Shares?|Shares of Beneficial Interest" +
    "|Common Shares of Beneficial Interest|American Depositary Shares.*|ADS.*" +
    "|Common Units.*|Limited Partnership Units|Units|Class [A-Z]))\\s*$",
  "i",
);

/** Only what starts like a type of security: "Banco Santander - Chile ADS" keeps its Chile. */
const AFTER_DASH = new RegExp(
  "\\s+-\\s+(?:(?:Class|Series) \\S+ .*|(?:Voting |Subordinate Voting |American )?" +
    "(?:Common|Ordinary|Ord|Depositary|Depository|Registered|Subordinate) .*|ADSs?|AD[SR]s? .*" +
    "|New York Registry Shares|Closed End Fund|Business Development Company" +
    "|Real Estate Investment Trust|Units of Beneficial Interest)$",
  "i",
);

export function companyName(securityName: string): string {
  let name = securityName.trim().replace(AFTER_DASH, "").replace(SECURITY_SUFFIX, "").trim();
  const the = name.match(/^(.*?)\s*\(The\)(.*)$/i);
  if (the) name = `The ${the[1]}${the[2]}`.trim();
  return name.replace(/[\s,]+$/, "") || securityName;
}
