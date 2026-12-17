import { describe, expect, it } from "vitest";
import { bucketKey, clientIp, windowStart } from "@/lib/rateLimitKeys";

describe("rate limit keys", () => {
  it("takes the client IP from x-real-ip, then the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.4", "x-forwarded-for": "203.0.113.1" })))
      .toBe("198.51.100.4");
    expect(clientIp(new Headers({ "x-forwarded-for": " 203.0.113.1 , 10.0.0.1" }))).toBe("203.0.113.1");
    expect(clientIp(new Headers())).toBeNull();
  });

  it("starts windows on whole multiples of their length", () => {
    const t = Date.UTC(2026, 11, 17, 10, 4, 59, 999);
    expect(windowStart(t, 60).toISOString()).toBe("2026-12-17T10:04:00.000Z");
    expect(windowStart(t + 1, 60).toISOString()).toBe("2026-12-17T10:05:00.000Z");
  });

  it("hashes the address so it is never stored, per scope and secret", async () => {
    const a = await bucketKey("auth", "203.0.113.1", "s1");
    expect(a).toMatch(/^auth:[A-Za-z0-9_-]{32}$/);
    expect(a).not.toContain("203.0.113.1");
    expect(await bucketKey("auth", "203.0.113.1", "s1")).toBe(a);
    expect(await bucketKey("search", "203.0.113.1", "s1")).not.toBe(a.replace("auth", "search"));
    expect(await bucketKey("auth", "203.0.113.1", "s2")).not.toBe(a);
    expect(await bucketKey("auth", "203.0.113.2", "s1")).not.toBe(a);
  });
});
