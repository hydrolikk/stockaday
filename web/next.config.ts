import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Locally, secrets live in the repo-root .env (shared with the Python jobs).
// On Vercel the file doesn't exist and the dashboard's variables are used instead.
const rootEnv = path.resolve(process.cwd(), "..", ".env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv); // never overrides variables already set

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    // Private site: no indexing anywhere (SPEC §5.1). The public demo is indexable (§5.5).
    if (process.env.DEMO_MODE === "1") return [];
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
};

export default nextConfig;
