import { describe, expect, it } from "vitest";
import {
  SESSION_DAYS, bearerMatches, createToken, safeEqual, safeNextPath, verifyToken,
} from "@/lib/auth";

const SECRET = "test-secret-0123456789";

describe("session tokens", () => {
  it("round-trips", async () => {
    expect(await verifyToken(await createToken(SECRET), SECRET)).toBe(true);
  });
  it("rejects another secret, tampering and garbage", async () => {
    const t = await createToken(SECRET);
    expect(await verifyToken(t, "other-secret")).toBe(false);
    const [exp, sig] = t.split(".");
    expect(await verifyToken(`${Number(exp) + 1}.${sig}`, SECRET)).toBe(false);
    expect(await verifyToken(`${exp}.${sig.slice(1)}x`, SECRET)).toBe(false);
    for (const bad of [undefined, "", ".", "abc", "123.", ".sig", "1e99.sig"]) {
      expect(await verifyToken(bad, SECRET)).toBe(false);
    }
  });
  it("rejects everything when the secret is unset", async () => {
    expect(await verifyToken(await createToken(SECRET), "")).toBe(false);
  });
  it("expires after the session length", async () => {
    const now = Date.UTC(2026, 0, 1);
    const t = await createToken(SECRET, now);
    const day = 86_400_000;
    expect(await verifyToken(t, SECRET, now + (SESSION_DAYS - 1) * day)).toBe(true);
    expect(await verifyToken(t, SECRET, now + SESSION_DAYS * day + 1)).toBe(false);
  });
});

describe("helpers", () => {
  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
  it("safeNextPath allows only same-site paths", () => {
    expect(safeNextPath("/stock/KO")).toBe("/stock/KO");
    expect(safeNextPath("/stock/KO?x=1")).toBe("/stock/KO?x=1");
    expect(safeNextPath(["/stock/KO", "/market"])).toBe("/"); // ?next= written twice
    for (const bad of [null, undefined, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "stock/KO"]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
});

describe("revalidation secret", () => {
  const secret = "x".repeat(32);
  it("accepts only the exact bearer token", () => {
    expect(bearerMatches(`Bearer ${secret}`, secret)).toBe(true);
    expect(bearerMatches(`Bearer ${secret}y`, secret)).toBe(false);
    expect(bearerMatches(`bearer ${secret}`, secret)).toBe(false);
    expect(bearerMatches(secret, secret)).toBe(false);
    expect(bearerMatches(null, secret)).toBe(false);
  });
  it("never opens with a missing or short secret", () => {
    expect(bearerMatches("Bearer ", "")).toBe(false);
    expect(bearerMatches("Bearer undefined", undefined)).toBe(false);
    expect(bearerMatches("Bearer short", "short")).toBe(false);
  });
});
