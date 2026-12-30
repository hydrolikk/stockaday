import { describe, expect, it } from "vitest";
import { passesForTeam } from "@/lib/teamNames";

describe("names that pass for the site or its team (SPEC §5.11)", () => {
  it("are refused, however they are written", () => {
    const refused = [
      "Admin", "Admin1", "007admin", "adm1n", "AdmIn", "Admln", "4dmin", "adrnin", "Site Admin", "SiteAdmin", "siteadmin",
      "admin_bob", "The Administrator", "a-d-m-i-n", "Head Moderator", "m0derator", "mod", "Mod 2", "Staff 3", "St4ff",
      "Official", "0fficial", "Official Bull", "support", "Support Team", "support-team1", "stockaday", "Stock-A-Day",
      "stock_a_day", "St0ck a day", "5tockaday", "StockADay Fan", "real stockaday", "system", "r00t", "Anonymous",
    ];
    for (const name of refused) expect(passesForTeam(name), name).toBe(true);
  });

  it("are not confused with harmless ones", () => {
    const fine = [
      "Badminton", "Badminton King", "Mad Minnie", "madminnie", "Nomad Miner", "Road Mint", "Stafford", "Flagstaff",
      "Officially Bullish", "Support Level", "Supporter", "Modern Bull", "Mod Squad", "Moderate Risk", "System Trader",
      "Rooted", "Stock Day", "Stock Trader", "A Stock a Month", "Daily Stocks", "Bull Run", "Player", "1234", "x_y-z9",
    ];
    for (const name of fine) expect(passesForTeam(name), name).toBe(false);
  });
});
