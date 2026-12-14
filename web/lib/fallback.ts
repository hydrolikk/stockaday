import { createHash } from "node:crypto";

// The fallback pick of SPEC §4.2. Also implemented in Python (jobs/pick/hashing.py): change
// both together and keep shared/fallback_vectors.json passing in both test suites.

/** First 8 bytes of sha256("fallback:" + date), as an unsigned big-endian 64-bit integer. */
export function fallbackHash(date: string): bigint {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`not an ISO date: ${date}`);
  return createHash("sha256").update(`fallback:${date}`, "ascii").digest().readBigUInt64BE(0);
}

/** Position of the fallback pick among n eligible stocks sorted by security_id. */
export function fallbackIndex(date: string, n: number | bigint): number {
  const count = BigInt(n);
  if (count <= BigInt(0)) throw new Error("no eligible stocks");
  return Number(fallbackHash(date) % count);
}
