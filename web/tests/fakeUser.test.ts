import { describe, expect, it } from "vitest";
import { fakeCookieValue, fakeUser } from "@/lib/fakeUser";

describe("fake e2e users", () => {
  it("are verified unless the address starts with 'unverified'", () => {
    expect(fakeUser("member@example.com")).toEqual({
      id: "fake:member@example.com", email: "member@example.com", name: "member", emailVerified: true,
      sessionStart: null,
    });
    expect(fakeUser("unverified@example.com").emailVerified).toBe(false);
  });

  it("become verified once the cookie says so", () => {
    const u = fakeUser("unverified@example.com|verified");
    expect(u.email).toBe("unverified@example.com");
    expect(u.emailVerified).toBe(true);
  });

  it("carry when the session began", () => {
    const at = Date.UTC(2026, 11, 20, 12);
    const u = fakeUser(fakeCookieValue("unverified@example.com", false, at));
    expect(u).toMatchObject({ email: "unverified@example.com", emailVerified: false, sessionStart: "2026-12-20T12:00:00.000Z" });
    expect(fakeUser(fakeCookieValue("a@example.com", true, at)).emailVerified).toBe(true);
  });
});
