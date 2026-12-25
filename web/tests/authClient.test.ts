import { beforeEach, describe, expect, it, vi } from "vitest";

// Neon's own toolkit, with only the network replaced: an upgrade that reports refusals another way
// has to fail here.
vi.mock("server-only", () => ({}));
vi.stubEnv("BETTER_AUTH_URL", "https://stockaday.app/api/auth");
const server = vi.fn();
vi.stubGlobal("fetch", server);

const { answer, authClient, failureText } = await import("@/lib/authClient");
const { tooManyResponse } = await import("@/lib/rateLimit");
const refuse = (status: number, body: unknown) => server.mockImplementation(async () => Response.json(body, { status }));
const signIn = () => answer(authClient().signIn.email({ email: "me@example.com", password: "not-this-one" }));
/** What the form shows. */
const shown = async (call: ReturnType<typeof answer>) => {
  const { failure, status } = await call;
  return failure && failureText(failure, status);
};

beforeEach(() => { server.mockReset(); });

describe("what the account forms say (SPEC §5.6)", () => {
  it("names a wrong password, with the code the Google hint looks for", async () => {
    refuse(401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
    const { failure, status } = await signIn();
    expect(failure).toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
    expect(status).toBe(401);
    expect(failureText(failure, status)).toBe("Wrong email or password.");
  });

  it("names the other refusals", async () => {
    refuse(422, { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", message: "User already exists. Use another email." });
    expect(await shown(answer(authClient().signUp.email({ email: "me@example.com", password: "long-enough", name: "me" }))))
      .toMatch(/already exists\. Log in instead/);
    refuse(400, { code: "INVALID_OTP", message: "Invalid OTP" });
    expect(await shown(answer(authClient().emailOtp.verifyEmail({ email: "me@example.com", otp: "000000" })))).toMatch(/not right/);
    expect(await shown(answer(authClient().emailOtp.resetPassword({ email: "me@example.com", otp: "000000", password: "long-enough" }))))
      .toMatch(/not right/);
    server.mockImplementation(async () => tooManyResponse({ ok: false, retryAfter: 30 } as Parameters<typeof tooManyResponse>[0]));
    expect(await shown(signIn())).toMatch(/Too many tries/);
  });

  it("passes on success, and keeps a lost connection apart from a refusal", async () => {
    server.mockImplementation(async () => Response.json({ redirect: false, token: "t", user: { id: "u1" } }));
    expect(await signIn()).toEqual({ failure: null, status: 200 });
    server.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(signIn()).rejects.toThrow("Failed to fetch");
  });
});
