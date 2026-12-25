import { beforeEach, describe, expect, it, vi } from "vitest";

const forwarded = vi.fn(async () => Response.json({ ok: true }));
const hit = vi.fn(async () => ({ ok: true, retryAfter: 0 }));
vi.mock("@/lib/neonAuth", () => ({ neonAuth: () => ({ handler: () => ({ GET: forwarded, POST: forwarded }) }) }));
vi.mock("@/lib/session", () => ({ googleSignIn: () => false }));
vi.mock("@/lib/rateLimit", () => ({ authLimit: () => ({}), hit, tooManyResponse: () => new Response(null, { status: 429 }) }));
vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.example.com");

const { GET, POST } = await import("@/app/api/auth/[...path]/route");
/** As Next.js calls it: the address as typed, the parts of the path decoded. */
const call = (path: string, run = POST) => run(
  new Request(`https://stockaday.app/api/auth/${path}`, { method: run === GET ? "GET" : "POST" }),
  { params: Promise.resolve({ path: path.split("/").map(decodeURIComponent) }) },
);

beforeEach(() => { forwarded.mockClear(); hit.mockClear(); });

describe("Neon Auth's endpoints on our address (SPEC §5.6)", () => {
  it("never let a browser remove only the sign-in", async () => {
    for (const path of ["delete-user", "delete%2Duser", "%64elete-user", "delete-user/callback"]) {
      expect((await call(path)).status, path).toBe(404);
      expect((await call(path, GET)).status, path).toBe(404);
    }
    expect(forwarded).not.toHaveBeenCalled();
  });

  it("count every way of writing a sign-in against the limit", async () => {
    for (const path of ["sign-in/email", "sign%2Din/email", "sign-in%2Femail"]) await call(path);
    expect(hit).toHaveBeenCalledTimes(3);
    await call("sign-out");
    expect(hit).toHaveBeenCalledTimes(3);
    expect(forwarded).toHaveBeenCalledTimes(4);
  });

  it("keep Google closed until it is turned on", async () => {
    for (const path of ["sign-in/social", "sign%2Din/social", "link-social"]) {
      expect((await call(path)).status, path).toBe(404);
    }
    expect(forwarded).not.toHaveBeenCalled();
  });
});
