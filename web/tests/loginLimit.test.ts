import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Limit, Verdict } from "@/lib/rateLimit";

const hit = vi.fn<(limit: Limit) => Promise<Verdict>>(async () => ({ ok: true, retryAfter: 0 }));
const setCookie = vi.fn();
vi.mock("@/lib/rateLimit", () => ({ hit, sitePasswordLimit: () => ({ scope: "site" }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: setCookie }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`to ${to}`); } }));
vi.stubEnv("SITE_PASSWORD", "the-right-one");
vi.stubEnv("SESSION_SECRET", "a-secret-for-this-test-only-0123456789");

const { login } = await import("@/app/login/actions");
const enter = (password: string) => {
  const form = new FormData();
  form.set("password", password);
  form.set("next", "/market");
  return login({}, form);
};

beforeEach(() => { setCookie.mockClear(); hit.mockClear(); });

describe("the private site's password page (SPEC §5.1)", () => {
  it("counts every try, right or wrong", async () => {
    expect(await enter("nope")).toEqual({ error: "Wrong password." });
    await expect(enter("the-right-one")).rejects.toThrow("to /market");
    expect(hit.mock.calls.map(([limit]) => limit.scope)).toEqual(["site", "site"]);
    expect(setCookie).toHaveBeenCalledTimes(1);
  });

  it("refuses even the right password once the tries are used up", async () => {
    hit.mockResolvedValueOnce({ ok: false, retryAfter: 541 }).mockResolvedValueOnce({ ok: false, retryAfter: 60 });
    expect(await enter("the-right-one")).toEqual({ error: "Too many tries. Try again in 10 minutes." });
    expect(await enter("the-right-one")).toEqual({ error: "Too many tries. Try again in 1 minute." });
    expect(setCookie).not.toHaveBeenCalled();
  });
});
