import { describe, expect, it } from "vitest";
import { fakeUser } from "@/lib/fakeUser";

describe("fake e2e users", () => {
  it("are verified unless the address starts with 'unverified'", () => {
    expect(fakeUser("member@example.com")).toEqual({
      id: "fake:member@example.com", email: "member@example.com", name: "member", emailVerified: true,
    });
    expect(fakeUser("unverified@example.com").emailVerified).toBe(false);
  });

  it("become verified once the cookie says so", () => {
    const u = fakeUser("unverified@example.com|verified");
    expect(u.email).toBe("unverified@example.com");
    expect(u.emailVerified).toBe(true);
  });
});
