import { afterEach, describe, expect, it, vi } from "vitest";
import { legalInfo } from "@/lib/legal";

describe("legal info", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("falls back to neutral wording when nothing is set", () => {
    vi.stubEnv("LEGAL_NAME", "");
    vi.stubEnv("CONTACT_EMAIL", "");
    vi.stubEnv("LEGAL_JURISDICTION", "");
    expect(legalInfo()).toEqual({
      operator: "the operator of Ticker of the Day", contact: null, jurisdiction: null,
    });
  });

  it("reads the operator, contact and law from the environment", () => {
    vi.stubEnv("LEGAL_NAME", " Example Ltd ");
    vi.stubEnv("CONTACT_EMAIL", "hello@example.com");
    vi.stubEnv("LEGAL_JURISDICTION", "Ontario, Canada");
    expect(legalInfo()).toEqual({
      operator: "Example Ltd", contact: "hello@example.com", jurisdiction: "Ontario, Canada",
    });
  });
});
