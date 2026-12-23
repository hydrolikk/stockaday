import { describe, expect, it } from "vitest";
import { counterPaths } from "@/lib/visitCounter";

describe("the visit counter's addresses", () => {
  // As Vercel sets it, with another ID.
  const config = JSON.stringify({
    analytics: { scriptSrc: "0123456789abcdef/script.js", viewEndpoint: "0123456789abcdef/view", eventEndpoint: "0123456789abcdef/event", sessionEndpoint: "0123456789abcdef/session" },
    speedInsights: { scriptSrc: "fedcba9876543210/script.js", endpoint: "fedcba9876543210/vitals" },
  });

  it("are the four that Vercel sets, and no others", () => {
    expect([...counterPaths(config)]).toEqual(["script.js", "view", "event", "session"].map((f) => `/0123456789abcdef/${f}`));
    expect([...counterPaths('{"analytics":{"scriptSrc":"/abc/script.js"}}')]).toEqual(["/abc/script.js"]);
  });

  it("are none when the setting is missing, unreadable or not an address", () => {
    for (const c of [undefined, "", "{", "null", "[]", "{}", '{"analytics":null}', '{"analytics":"x"}']) expect(counterPaths(c).size, c).toBe(0);
    for (const v of ["", "/", "market", "/market", "https://example.com/script.js", "a/../market", "a/b/c", 5]) {
      expect(counterPaths(JSON.stringify({ analytics: { scriptSrc: v } })).size, String(v)).toBe(0);
    }
  });
});
