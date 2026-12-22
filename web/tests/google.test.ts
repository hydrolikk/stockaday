import { describe, expect, it } from "vitest";
import { googleErrorText, googleUrls } from "@/lib/google";

describe("Google sign-in (SPEC §5.6)", () => {
  it("gives Neon Auth absolute addresses that keep the page to return to", () => {
    const u = googleUrls("https://stockaday.app", "/stock/BRK.B?range=1y&x=a b");
    const back = new URL(u.callbackURL);
    expect(back.origin + back.pathname).toBe("https://stockaday.app/auth/google");
    expect(back.searchParams.get("next")).toBe("/stock/BRK.B?range=1y&x=a b");
    const failed = new URL(u.errorCallbackURL);
    expect(failed.origin + failed.pathname).toBe("https://stockaday.app/auth/sign-in");
    expect(failed.searchParams.get("next")).toBe("/stock/BRK.B?range=1y&x=a b");
  });

  it("explains the errors a visitor can act on", () => {
    expect(googleErrorText(undefined)).toBeUndefined();
    expect(googleErrorText("")).toBeUndefined();
    expect(googleErrorText("access_denied")).toMatch(/cancelled/);
    expect(googleErrorText("account_not_linked")).toMatch(/never confirmed/);
    expect(googleErrorText(["account_not_linked", "x"])).toMatch(/never confirmed/);
  });

  it("never repeats what the address says", () => {
    for (const code of ["Call 555-0100 to unlock your account", "<b>x</b>", "constructor", "__proto__"]) {
      expect(googleErrorText(code)).toBe("Google sign-in did not work. Try again, or use your email and password.");
    }
  });
});
