import { describe, expect, it } from "vitest";
import { isOffensive } from "@/lib/nameFilter";

describe("the word filter for names", () => {
  it("refuses offensive words in English and French", () => {
    for (const name of [
      "Fuck", "fuck you", "FuckTesla", "Bullshit", "Bull Shit", "ShitPoster", "smart ass", "SmartAss", "Moby Dick",
      "Nazi", "Hitler 2", "KKK", "Rapist", "tits", "Retard", "1488", "Porn Stocks",
      "connard", "Gros Connard", "Salope", "putain", "Pute", "Nique ta mere", "encule",
    ]) expect(isOffensive(name), name).toBe(true);
  });

  it("sees through digits, spacing, capitals and stretched letters", () => {
    for (const name of [
      "sh1t", "5h1t", "a55", "a55ho1e", "D1ck", "s1ut", "fuuuuck", "FuCk", "fUcK", "f u c k", "F-U-C-K You", "s_h_i_t",
      "Mr f u c k", "S.H.I.T Club", "sh!t happens", "Dick99", "99 dicks", "cunt69", "4sses", "pussyyy",
    ]) expect(isOffensive(name), name).toBe(true);
  });

  it("leaves harmless names alone", () => {
    for (const name of [
      "Bull Run", "BearHug", "Lucky_7", "Tin Oracle", "Push It Up", "PushIt", "Cash It In", "Wish It", "Scunthorpe Utd",
      "Cockburn", "Hancock", "Peacock", "Dickens", "Dickson", "Asset Hunter", "Assassin", "Classic", "Bass Pro", "Class 455",
      "Pass 55", "Analyst Joe", "Canal Trader", "Cumulative", "Cumberland", "Document", "Titan 9", "Tit for Tat", "Stitch",
      "Grape Ape", "Rapeseed", "Rapid Fire", "Therapist", "Essex", "Sexton", "Shiitake", "Yamashita", "Matsushita 9", "Kung Fu",
      "Fukuoka", "FKWL Holder", "Montenegro", "Toro Negro", "Pakistan Bull", "Raccoon", "Tycoon", "Spicy Calls", "Nigel",
      "Nigeria", "Snigger", "Japan Bull", "Computer", "Reputed", "Dominique", "Salopette", "Merdeka", "Torpedo", "Hooker",
      "A B C Traders", "Bull 88", "S&P 500", "Bob's Bulls & Bears!", "x_y-z9", "Slutsky", "Pen Is Up", "Pussycat", "Ashkenazi",
    ]) expect(isOffensive(name), name).toBe(false);
  });
});
