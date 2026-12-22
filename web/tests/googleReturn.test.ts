import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The return from Google (app/auth/google/route.ts) with the real @neon/auth library, so an
// upgrade that changes its cookies or its redirect fails here. Only Neon Auth's server is faked.
const state = vi.hoisted(() => ({ on: true, user: null as { id: string } | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/origin", () => ({ requestOrigin: async () => "https://stockaday.app" }));
vi.mock("@/lib/session", () => ({
  fakeAuth: () => false, googleSignIn: () => state.on, getSessionUser: async () => state.user,
}));

const CHALLENGE = "__Secure-neon-auth.session_challenge=abc";
const SESSION = "__Secure-neon-auth.session_token";
const upstream = vi.fn<(url: string, cookie: string | null) => Response>();

async function visit(path: string, cookie?: string) {
  const { GET } = await import("@/app/auth/google/route");
  const res = await GET(new NextRequest(`https://stockaday.app${path}`, { headers: cookie ? { cookie } : {} }));
  const to = new URL(res.headers.get("location")!, "https://stockaday.app");
  return { to, at: to.origin + to.pathname, cookies: res.headers.getSetCookie().join("\n") };
}

beforeEach(() => {
  vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.test/db/auth");
  vi.stubEnv("NEON_AUTH_COOKIE_SECRET", "s".repeat(40));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = new Request(input, init);
    return upstream(r.url, r.headers.get("cookie"));
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  state.on = true;
  state.user = null;
  upstream.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const session = () => {
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  return new Response(JSON.stringify({
    session: { id: "s1", userId: "u1", token: "tok", createdAt: now, updatedAt: now, expiresAt: later },
    user: { id: "u1", email: "a@example.com", name: "A", emailVerified: true, createdAt: now, updatedAt: now },
  }), { headers: { "content-type": "application/json", "set-cookie": `${SESSION}=tok; Path=/; HttpOnly; Secure; SameSite=None` } });
};
const refused = (status: number, code: string) =>
  new Response(JSON.stringify({ code, message: code }), { status, headers: { "content-type": "application/json" } });

describe("back from Google", () => {
  it("swaps the one-time code for the session cookie, then goes to the page asked for", async () => {
    upstream.mockImplementation(session);
    const first = await visit("/auth/google?next=%2Fstock%2FKO&neon_auth_session_verifier=v1", CHALLENGE);
    expect(upstream.mock.calls[0][0]).toContain("https://auth.test/db/auth/get-session?");
    expect(upstream.mock.calls[0][0]).toContain("neon_auth_session_verifier=v1");
    expect(upstream.mock.calls[0][1]).toContain("session_challenge=abc");
    expect(first.at).toBe("https://stockaday.app/auth/google");
    expect(first.to.searchParams.has("neon_auth_session_verifier")).toBe(false);
    expect(first.cookies).toContain(`${SESSION}=tok`);
    expect(first.cookies).toMatch(/HttpOnly/i);
    expect(first.cookies).toMatch(/Secure/i);

    state.user = { id: "u1" };
    const second = await visit(first.to.pathname + first.to.search);
    expect(second.to.href).toBe("https://stockaday.app/stock/KO");
  });

  it("refuses a code without the cookie set before leaving, such as one from someone else's link", async () => {
    upstream.mockImplementation(session);
    const r = await visit("/auth/google?neon_auth_session_verifier=stolen");
    expect(r.at).toBe("https://stockaday.app/auth/sign-in");
    expect(r.to.searchParams.get("error")).toBe("failed");
    expect(r.cookies).not.toContain(SESSION);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([[400, "VERIFICATION_NOT_FOUND"], [503, "UNAVAILABLE"]])("says so when Neon Auth answers %i %s", async (status, code) => {
    upstream.mockImplementation(() => refused(status, code));
    let r = await visit("/auth/google?next=%2Fabout&neon_auth_session_verifier=old", CHALLENGE);
    if (r.at.endsWith("/auth/google")) r = await visit(r.to.pathname + r.to.search);
    expect(r.at).toBe("https://stockaday.app/auth/sign-in");
    expect(r.to.searchParams.get("error")).toBeTruthy();
    expect(r.to.searchParams.get("next")).toBe("/about");
    expect(r.cookies).not.toContain(`${SESSION}=tok`);
  });

  it("only ever goes to a page of this site", async () => {
    state.user = { id: "u1" };
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example"]) {
      expect((await visit(`/auth/google?next=${encodeURIComponent(next)}`)).to.href).toBe("https://stockaday.app/");
    }
    expect((await visit("/auth/google")).to.href).toBe("https://stockaday.app/account");
  });

  it("does nothing while Google sign-in is off", async () => {
    state.on = false;
    const r = await visit("/auth/google?neon_auth_session_verifier=v1", CHALLENGE);
    expect(r.at).toBe("https://stockaday.app/auth/sign-in");
    expect(upstream).not.toHaveBeenCalled();
  });
});
