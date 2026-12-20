import { describe, expect, it } from "vitest";
import { sessionBlock } from "@/lib/access";
import { adjustmentFor, checkReason, checkTitle } from "@/lib/userAdminRules";
import { MAX_LEVEL, levelFor, levelStart } from "@/lib/xp";

describe("checkTitle", () => {
  it("trims, squeezes spaces and clears when empty", () => {
    expect(checkTitle("  Market   Wizard ")).toEqual({ ok: true, value: "Market Wizard" });
    expect(checkTitle("   ")).toEqual({ ok: true, value: null });
  });
  it("refuses long titles and markup", () => {
    expect(checkTitle("x".repeat(41)).ok).toBe(false);
    expect(checkTitle("<b>Boss</b>").ok).toBe(false);
  });
});

describe("adjustmentFor", () => {
  it("lands the player at the start of the level", () => {
    for (const [earned, level] of [[0, 5], [12_345, 3], [700, 1], [50, MAX_LEVEL]] as const) {
      const adj = adjustmentFor(earned, level)!;
      expect(levelFor(earned + adj).level).toBe(level);
      expect(earned + adj).toBe(levelStart(level));
    }
  });
  it("refuses levels out of range", () => {
    expect(adjustmentFor(0, 0)).toBeNull();
    expect(adjustmentFor(0, MAX_LEVEL + 1)).toBeNull();
    expect(adjustmentFor(0, 2.5)).toBeNull();
  });
});

describe("checkReason", () => {
  it("keeps 200 characters and drops empty reasons", () => {
    expect(checkReason(" spam ")).toBe("spam");
    expect(checkReason("")).toBeNull();
    expect(checkReason("x".repeat(300))).toHaveLength(200);
  });
});

describe("sessionBlock", () => {
  const ok = { suspendedAt: null, sessionsRevokedAt: null };
  it("blocks suspended accounts, never admins", () => {
    expect(sessionBlock({ ...ok, suspendedAt: "2026-12-20T00:00:00.000Z" }, null, false)).toBe("suspended");
    expect(sessionBlock({ ...ok, suspendedAt: "2026-12-20T00:00:00.000Z" }, null, true)).toBeNull();
    expect(sessionBlock(ok, null, false)).toBeNull();
  });
  it("signs out sessions that began before the revocation", () => {
    const a = { ...ok, sessionsRevokedAt: "2026-12-20T12:00:00.000Z" };
    expect(sessionBlock(a, "2026-12-20T11:59:59.000Z", false)).toBe("signed-out");
    expect(sessionBlock(a, null, false)).toBe("signed-out");
    expect(sessionBlock(a, "2026-12-20T12:00:01.000Z", false)).toBeNull();
  });
});
