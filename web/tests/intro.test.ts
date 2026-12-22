import { describe, expect, it } from "vitest";
import { INTRO_MAX, introLine } from "@/lib/intro";

describe("the line under the company's name", () => {
  it("is the summary's own when it has one", () => {
    expect(introLine({ tagline: " Makes soft drinks. ", business: "Acme makes drinks." })).toBe("Makes soft drinks.");
    expect(introLine(null)).toBeNull();
    expect(introLine({ tagline: null, business: " " })).toBeNull();
  });

  it("else the summary's first sentence, not cut at the dot of a name", () => {
    expect(introLine({ tagline: null, business: "Acme Inc. Class A makes drinks. It sells them." }))
      .toBe("Acme Inc. Class A makes drinks.");
    expect(introLine({ tagline: "", business: "Acme is a U.S. Bank with 3.5 million clients. More." }))
      .toBe("Acme is a U.S. Bank with 3.5 million clients.");
  });

  it("shortened at a word when it is long", () => {
    const line = introLine({
      tagline: null,
      business: "Acme sells nutrition products, mainly weight-management shakes and meal replacements plus supplements, "
        + "sports drinks and skin care, in about 95 markets.",
    })!;
    expect(line).toBe("Acme sells nutrition products, mainly weight-management shakes and meal replacements plus supplements, sports…");
    expect(line.length).toBeLessThanOrEqual(INTRO_MAX + 1);
  });
});
