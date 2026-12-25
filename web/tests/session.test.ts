import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
const getSession = vi.fn();
vi.mock("@/lib/neonAuth", () => ({ neonAuth: () => ({ getSession }) }));

const { getSessionUser, sessionStillThere } = await import("@/lib/session");
const noCookies = new Error("Cookies can only be modified in a Server Action or Route Handler. Read more: …");
const data = {
  user: { id: "u1", email: "me@example.com", name: "", emailVerified: true },
  session: { createdAt: "2026-12-25T10:00:00.000Z" },
};

beforeEach(() => { getSession.mockReset(); });

describe("the session in a page (SPEC §5.6)", () => {
  it("survives Neon Auth extending it, which a page cannot store", async () => {
    getSession.mockRejectedValueOnce(noCookies).mockResolvedValue({ data });
    expect(await getSessionUser()).toEqual({
      id: "u1", email: "me@example.com", name: null, emailVerified: true, sessionStart: "2026-12-25T10:00:00.000Z",
    });
  });

  it("is a visitor's once it is gone, such as on another device of a deleted account", async () => {
    getSession.mockRejectedValue(noCookies);
    expect(await getSessionUser()).toBeNull();
    expect(await sessionStillThere()).toBe(false);
  });

  it("asks Neon Auth itself, not the cookie, whether it is still there", async () => {
    getSession.mockResolvedValue({ data });
    expect(await sessionStillThere()).toBe(true);
    expect(getSession).toHaveBeenCalledWith({ query: { disableCookieCache: "true" } });
  });

  it("hides no other failure", async () => {
    getSession.mockRejectedValue(new Error("Dynamic server usage"));
    await expect(getSessionUser()).rejects.toThrow("Dynamic server usage");
  });
});
