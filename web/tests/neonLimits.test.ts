import { afterEach, describe, expect, it, vi } from "vitest";
import { isCounted, shareOf, whenThereIsRoom } from "@/lib/neonLimits";

// What Neon Auth allows per calling address, measured in December 2026.
const NEON = {
  "sign-in/email": [5, 10], "sign-up/email": [5, 10], "email-otp/send-verification-otp": [3, 60],
  "email-otp/verify-email": [9, 60], "email-otp/reset-password": [9, 60],
} as const;

afterEach(() => { vi.useRealTimers(); });

describe("one visitor's share of Neon Auth's count (SPEC §5.6)", () => {
  it("never uses it up, even across two of our windows", () => {
    for (const [path, [max, seconds]] of Object.entries(NEON)) {
      expect(isCounted(path), path).toBe(true);
      const share = shareOf(path);
      expect(share.windowSec, path).toBe(seconds);
      expect(share.max * 2, path).toBeLessThan(max);
      expect(share.scope).toBe(`neon:${path}`);
    }
    for (const path of ["sign-out", "sign-in/social", "constructor", ""]) expect(isCounted(path), path).toBe(false);
  });
});

describe("waiting for room", () => {
  const busy = () => new Response(null, { status: 429 });

  it("asks once when there is room, or when the answer is a plain refusal", async () => {
    for (const status of [200, 401, 403, 500]) {
      const call = vi.fn(async () => new Response(null, { status }));
      expect((await whenThereIsRoom(call)).status).toBe(status);
      expect(call).toHaveBeenCalledTimes(1);
    }
  });

  it("outlasts two of Neon's 10-second windows, then gives up within 22 seconds", async () => {
    vi.useFakeTimers();
    for (const random of [0, 0.5, 0.999]) {
      vi.spyOn(Math, "random").mockReturnValue(random);
      const start = Date.now();
      const tries: number[] = [];
      const res = whenThereIsRoom(async () => { tries.push(Date.now() - start); return busy(); });
      await vi.runAllTimersAsync();
      expect((await res).status).toBe(429);
      expect(tries).toHaveLength(8);
      expect(tries.at(-1)).toBeGreaterThan(13_000);
      expect(tries.at(-1)).toBeLessThan(22_000);
    }
    vi.restoreAllMocks();
  });
});
