import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Limit, Verdict } from "@/lib/rateLimit";

const forwarded = vi.fn<(request: Request) => Promise<Response>>(async () => Response.json({ ok: true }));
const hit = vi.fn<(limit: Limit) => Promise<Verdict>>(async () => ({ ok: true, retryAfter: 0 }));
vi.mock("@/lib/neonAuth", () => ({ neonAuth: () => ({ handler: () => ({ GET: forwarded, POST: forwarded }) }) }));
const google = vi.fn(() => false);
vi.mock("@/lib/session", () => ({ googleSignIn: () => google() }));
vi.mock("@/lib/rateLimit", () => ({ authLimit: () => ({ scope: "auth" }), hit, tooManyResponse: () => new Response(null, { status: 429 }) }));
vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.example.com");

const { GET, POST } = await import("@/app/api/auth/[...path]/route");
/** As Next.js calls it: the address as typed, the parts of the path decoded. */
const call = (path: string, run = POST) => run(
  new Request(`https://stockaday.app/api/auth/${path}`, { method: run === GET ? "GET" : "POST" }),
  { params: Promise.resolve({ path: path.split("/").map(decodeURIComponent) }) },
);

const counted = () => hit.mock.calls.map(([limit]) => limit.scope);

beforeEach(() => { forwarded.mockClear(); hit.mockClear(); google.mockReturnValue(false); });
afterEach(() => { vi.useRealTimers(); });

describe("Neon Auth's endpoints on our address (SPEC §5.6)", () => {
  it("pass on what our forms call", async () => {
    const posts = [
      "sign-up/email", "sign-in/email", "sign-out",
      "email-otp/send-verification-otp", "email-otp/verify-email", "email-otp/reset-password",
    ];
    for (const path of posts) expect((await call(path)).status, path).toBe(200);
    expect((await call("get-session", GET)).status).toBe(200);
    expect(forwarded).toHaveBeenCalledTimes(posts.length + 1);
  });

  it("refuse everything else Neon Auth offers, now or after an update", async () => {
    const others = [
      "reference", "open-api/generate-schema", "admin/list-users", "admin/set-role", "organization/create",
      "update-user", "change-email", "change-password", "list-sessions", "sign-in/email-otp", "sign-in/magic-link",
      "token", "jwks", "ok", "sign-in", "", "sign-in/email/extra", "get-session/..%2Freference", "Sign-In/Email",
    ];
    for (const path of others) {
      expect((await call(path)).status, path).toBe(404);
      expect((await call(path, GET)).status, path).toBe(404);
    }
    expect((await call("get-session")).status).toBe(404); // read only
    expect((await call("sign-in/email", GET)).status).toBe(404);
    expect(forwarded).not.toHaveBeenCalled();
  });

  it("never let a browser remove only the sign-in", async () => {
    for (const path of ["delete-user", "delete%2Duser", "%64elete-user", "delete-user/callback"]) {
      expect((await call(path)).status, path).toBe(404);
      expect((await call(path, GET)).status, path).toBe(404);
    }
    expect(forwarded).not.toHaveBeenCalled();
  });

  it("count every way of writing a sign-in against the limit", async () => {
    for (const path of ["sign-in/email", "sign%2Din/email", "sign-in%2Femail"]) await call(path);
    const each = ["auth", "neon:sign-in/email"];
    expect(counted()).toEqual([...each, ...each, ...each]);
    await call("sign-out");
    expect(hit).toHaveBeenCalledTimes(6);
    expect(forwarded).toHaveBeenCalledTimes(4);
  });

  it("refuse a visitor who used up their share, before Neon Auth counts it", async () => {
    hit.mockImplementation(async (limit) => ({ ok: !limit.scope.startsWith("neon:"), retryAfter: 5 }));
    expect((await call("sign-in/email")).status).toBe(429);
    expect(forwarded).not.toHaveBeenCalled();
    hit.mockImplementation(async () => ({ ok: true, retryAfter: 0 }));
  });

  it("wait for room when Neon Auth's count is used up, and send the same request again", async () => {
    vi.useFakeTimers();
    const bodies: string[] = [];
    forwarded.mockImplementation(async (request) => {
      bodies.push(await request.text());
      return bodies.length < 3 ? new Response(null, { status: 429 }) : Response.json({ ok: true });
    });
    const answer = POST(
      new Request("https://stockaday.app/api/auth/sign-in/email", { method: "POST", body: '{"email":"me@example.com"}' }),
      { params: Promise.resolve({ path: ["sign-in", "email"] }) },
    );
    await vi.runAllTimersAsync();
    expect((await answer).status).toBe(200);
    expect(bodies).toEqual(Array(3).fill('{"email":"me@example.com"}'));
    forwarded.mockImplementation(async () => Response.json({ ok: true }));
  });

  it("keep Google closed until it is turned on", async () => {
    for (const path of ["sign-in/social", "sign%2Din/social", "link-social"]) {
      expect((await call(path)).status, path).toBe(404);
    }
    expect(forwarded).not.toHaveBeenCalled();
    google.mockReturnValue(true);
    expect((await call("sign-in/social")).status).toBe(200);
    expect((await call("link-social")).status).toBe(404); // no form of ours joins accounts
  });
});
