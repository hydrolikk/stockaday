// Creates a fresh e2e database, applies the real migrations (via the Python runner) and seeds it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { E2E_DB, adminUrl, ownerUrl } from "./env";

export default async function globalSetup() {
  const admin = postgres(adminUrl(), { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${E2E_DB} OWNER jobs_rw`);
  } finally {
    await admin.end();
  }
  const root = path.resolve(__dirname, "../..");
  execFileSync("uv", ["run", "--project", "jobs", "python", "-m", "jobs.migrate"], {
    cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: ownerUrl() },
  });
  const owner = postgres(ownerUrl(), { max: 1, onnotice: () => {} });
  try {
    await owner.unsafe(readFileSync(path.join(__dirname, "seed.sql"), "utf8"));
  } finally {
    await owner.end();
  }
  // key_stats (market cap, P/E), the analytics and the risk scores come from the real jobs, run on
  // the seeded rows.
  for (const job of ["jobs.stats", "jobs.analytics", "jobs.scores"]) {
    // --no-fetch: the Yahoo fallback reads the seeded provider_fundamentals, and the scores do without
    // the Fama-French factors, so nothing touches the network.
    const extra = job === "jobs.analytics" ? ["--today", "2026-12-12"] : ["--no-fetch"];
    execFileSync("uv", ["run", "--project", "jobs", "python", "-m", job, ...extra], {
      cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: ownerUrl() },
    });
  }
  const after = postgres(ownerUrl(), { max: 1, onnotice: () => {} });
  try {
    await after.unsafe(readFileSync(path.join(__dirname, "after-analytics.sql"), "utf8"));
  } finally {
    await after.end();
  }
}
