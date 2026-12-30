import { beforeEach, describe, expect, it, vi } from "vitest";

// Neon's own toolkit, with only the network replaced: an upgrade that reports refusals another way
// has to fail here.
vi.mock("server-only", () => ({}));
vi.stubEnv("BETTER_AUTH_URL", "https://stockaday.app/api/auth");
const server = vi.fn();
vi.stubGlobal("fetch", server);

const { answer, authClient, failureText, sendCode } = await import("@/lib/authClient");
const { tooManyResponse } = await import("@/lib/rateLimit");
const refuse = (status: number, body: unknown) => server.mockImplementation(async () => Response.json(body, { status }));
const signIn = () => answer(authClient().signIn.email({ email: "me@example.com", password: "not-this-one" }));
/** What the form shows. */
const shown = async (call: ReturnType<typeof answer>) => {
  const { failure, status } = await call;
  return failure && failureText(failure, status);
};

beforeEach(() => { server.mockReset(); });

describe("the addresses the account forms call (SPEC §5.6)", () => {
  // app/api/auth/[...path]/route.ts passes on these and nothing else: another one has to be added there.
  it("are the ones our proxy passes on", async () => {
    server.mockImplementation(async () => Response.json({ success: true }));
    const c = authClient();
    const email = "me@example.com";
    await c.signUp.email({ email, password: "long-enough", name: "me" });
    await c.signIn.email({ email, password: "long-enough" });
    await c.signIn.social({ provider: "google", callbackURL: "/auth/google", disableRedirect: true });
    await c.emailOtp.sendVerificationOtp({ email, type: "email-verification" });
    await c.emailOtp.verifyEmail({ email, otp: "123456" });
    await c.emailOtp.resetPassword({ email, otp: "123456", password: "long-enough" });
    await c.getSession();
    await c.signOut();
    const called = server.mock.calls.map(([url, init]) =>
      `${init?.method ?? "GET"} ${new URL(String(url), "https://stockaday.app").pathname.replace("/api/auth/", "")}`);
    expect([...new Set(called)].sort()).toEqual([
      "GET get-session", "POST email-otp/reset-password", "POST email-otp/send-verification-otp",
      "POST email-otp/verify-email", "POST sign-in/email", "POST sign-in/social", "POST sign-out", "POST sign-up/email",
    ]);
  });
});

describe("asking for an emailed code (SPEC §5.6)", () => {
  const NEON = "https://auth.example.com/db/auth";
  const direct = `${NEON}/email-otp/send-verification-otp`;
  const asked = () => server.mock.calls.map(([url]) => String(url));

  it("goes straight from the browser to Neon Auth, without cookies", async () => {
    server.mockImplementation(async () => Response.json({ success: true }));
    expect(await sendCode(NEON, "me@example.com", "forget-password")).toEqual({ failure: null, status: 200 });
    expect(asked()).toEqual([direct]);
    const init = server.mock.calls[0][1];
    expect(init).toMatchObject({ method: "POST", credentials: "omit" });
    expect(JSON.parse(init.body)).toEqual({ email: "me@example.com", type: "forget-password" });
  });

  it("goes through our server when the browser cannot reach it", async () => {
    server.mockImplementation(async (url) => {
      if (String(url) === direct) throw new TypeError("Failed to fetch");
      return Response.json({ success: true });
    });
    expect(await sendCode(NEON, "me@example.com", "email-verification")).toEqual({ failure: null, status: 200 });
    expect(asked()).toHaveLength(2);
    expect(asked()[1]).toContain("/api/auth/email-otp/send-verification-otp");
    server.mockClear();
    await sendCode(null, "me@example.com", "email-verification");
    expect(asked()).toHaveLength(1);
    expect(asked()[0]).toContain("/api/auth/");
  });

  it("does not ask twice when Neon Auth says no", async () => {
    refuse(429, { message: "Too many requests. Please try again later." });
    const { failure, status } = await sendCode(NEON, "me@example.com", "email-verification");
    expect(failureText(failure, status)).toMatch(/Too many tries/);
    expect(asked()).toEqual([direct]);
  });
});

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
