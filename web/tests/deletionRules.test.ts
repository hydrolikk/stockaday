import { describe, expect, it } from "vitest";
import { RECENT_HOURS, TOO_OLD, recentSignIn, sameEmail, selfRemoval } from "@/lib/deletionRules";

describe("deleting one's own account (SPEC §5.6)", () => {
  it("needs a sign-in from the last day", () => {
    const now = Date.parse("2026-12-25T12:00:00Z");
    const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
    expect(recentSignIn(ago(0), now)).toBe(true);
    expect(recentSignIn(ago(RECENT_HOURS - 0.1), now)).toBe(true);
    expect(recentSignIn(ago(RECENT_HOURS), now)).toBe(false);
    expect(recentSignIn(ago(24 * 6), now)).toBe(false);
    expect(recentSignIn(null, now)).toBe(false);
    expect(recentSignIn("not a date", now)).toBe(false);
  });

  it("needs the account's own email typed", () => {
    expect(sameEmail("Me@Example.com ", "me@example.com")).toBe(true);
    expect(sameEmail("you@example.com", "me@example.com")).toBe(false);
    expect(sameEmail("", "me@example.com")).toBe(false);
    expect(sameEmail(null, "me@example.com")).toBe(false);
  });

  it("counts the sign-in as removed only when Neon Auth says so", () => {
    expect(selfRemoval({ data: { success: true, message: "User deleted" }, error: null })).toBeNull();
    expect(selfRemoval({ data: { success: true, message: "Verification email sent" } })).toMatch(/email/);
    expect(selfRemoval({ data: { success: false } })).toMatch(/did not confirm/);
    expect(selfRemoval({ data: null, error: null })).toMatch(/did not confirm/);
    expect(selfRemoval(undefined)).toMatch(/did not confirm/);
  });

  it("tells an old sign-in from a refusal", () => {
    // As the toolkit renames Better Auth's SESSION_EXPIRED, and as it passes on what it does not know.
    expect(selfRemoval({ error: { status: 401, code: "session_expired", message: "Session has expired" } })).toBe(TOO_OLD);
    expect(selfRemoval({ error: { status: 403, code: "forbidden", message: "Session is not fresh" } })).toBe(TOO_OLD);
    expect(selfRemoval({ error: { status: 404, code: "user_not_found", message: "Not Found" } }))
      .toBe("Neon Auth answered 404 user_not_found Not Found");
    expect(selfRemoval({ error: {} })).toBe("Neon Auth answered with an error");
  });
});
