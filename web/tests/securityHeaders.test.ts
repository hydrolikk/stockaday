import { describe, expect, it } from "vitest";
import { contentPolicy, securityHeaders } from "@/lib/securityHeaders";

const rule = (policy: string, name: string) => policy.split("; ").find((r) => r.startsWith(`${name} `));

describe("what browsers refuse on our pages (SPEC §5.1)", () => {
  it("lets no other site show them, and nothing run or call from elsewhere", () => {
    const policy = contentPolicy();
    expect(rule(policy, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(rule(policy, "script-src")).toBe("script-src 'self' 'unsafe-inline'");
    expect(rule(policy, "connect-src")).toBe("connect-src 'self'");
    expect(rule(policy, "object-src")).toBe("object-src 'none'");
    expect(rule(policy, "base-uri")).toBe("base-uri 'self'");
  });

  it("lets error reports through to Sentry's address, without the key in it", () => {
    expect(rule(contentPolicy({ dsn: "https://abc123@o1.ingest.us.sentry.io/42" }), "connect-src"))
      .toBe("connect-src 'self' https://o1.ingest.us.sentry.io");
    expect(rule(contentPolicy({ dsn: "" }), "connect-src")).toBe("connect-src 'self'");
    expect(rule(contentPolicy({ dsn: "not an address" }), "connect-src")).toBe("connect-src 'self'");
  });

  it("lets the browser ask Neon Auth for an emailed code", () => {
    const neonAuth = "https://ep-example.neonauth.us-east-1.aws.neon.tech/tickerday/auth";
    expect(rule(contentPolicy({ neonAuth }), "connect-src"))
      .toBe("connect-src 'self' https://ep-example.neonauth.us-east-1.aws.neon.tech");
    expect(rule(contentPolicy({ neonAuth: "" }), "connect-src")).toBe("connect-src 'self'");
  });

  it("lets the subscription forms lead to Stripe", () => {
    expect(rule(contentPolicy(), "form-action")).toContain("https://checkout.stripe.com https://billing.stripe.com");
  });

  it("allows eval in development only, where Next.js needs it", () => {
    expect(contentPolicy({ dev: true })).toContain("'unsafe-eval'");
    expect(contentPolicy()).not.toContain("'unsafe-eval'");
  });

  it("comes with the older headers", () => {
    expect(securityHeaders()[0].key).toBe("Content-Security-Policy"); // next.config.ts counts on it
    const all = Object.fromEntries(securityHeaders().map((h) => [h.key, h.value]));
    expect(all).toMatchObject({
      "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin",
    });
    expect(all["Permissions-Policy"]).toContain("camera=()");
  });
});
