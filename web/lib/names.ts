// The symbol directory names securities, not companies:
// "Coca-Cola Company (The) Common Stock" -> "The Coca-Cola Company".

const SECURITY_SUFFIX = new RegExp(
  "\\s+(?:(?:New |Series [A-Z] |Class [A-Z] |Non-Voting |Subordinate Voting )*" +
    "(?:Common Stock|Common Shares?|Ordinary Shares?|Shares of Beneficial Interest" +
    "|Common Shares of Beneficial Interest|American Depositary Shares.*|ADS.*" +
    "|Common Units.*|Limited Partnership Units|Units|Class [A-Z]))\\s*$",
  "i",
);

export function companyName(securityName: string): string {
  let name = securityName.trim().replace(SECURITY_SUFFIX, "").trim();
  const the = name.match(/^(.*?)\s*\(The\)(.*)$/i);
  if (the) name = `The ${the[1]}${the[2]}`.trim();
  return name.replace(/[\s,]+$/, "") || securityName;
}
