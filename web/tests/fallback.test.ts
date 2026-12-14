import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fallbackHash, fallbackIndex } from "@/lib/fallback";

interface Vector { date: string; hash: string; n: number; index: number }

// The same file the Python tests read: both implementations must agree on every vector.
const file = path.resolve(__dirname, "../../shared/fallback_vectors.json");
const { vectors } = JSON.parse(readFileSync(file, "utf8")) as { vectors: Vector[] };

describe("fallback hash", () => {
  it("has the shared vectors", () => expect(vectors.length).toBeGreaterThanOrEqual(10));

  it.each(vectors)("$date with n = $n", (v) => {
    expect(fallbackHash(v.date).toString(16).padStart(16, "0")).toBe(v.hash);
    // n above 2^53 can't be a safe JS number; the JSON parser rounds it, so use BigInt text.
    const n = Number.isSafeInteger(v.n) ? v.n : BigInt(rawN(v.date));
    expect(fallbackIndex(v.date, n)).toBe(v.index);
  });

  it("rejects bad input", () => {
    expect(() => fallbackIndex("2026-12-14", 0)).toThrow();
    expect(() => fallbackHash("14/12/2026")).toThrow();
  });
});

/** The exact digits of n for a vector, read from the file's text. */
function rawN(date: string): string {
  const text = readFileSync(file, "utf8");
  const m = text.match(new RegExp(`"date": "${date}"[^}]*"n": (\\d+)`));
  if (!m) throw new Error(`no vector for ${date}`);
  return m[1];
}
