import { existsSync } from "node:fs";
import path from "node:path";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { securityHeaders } from "./lib/securityHeaders";

// Locally, secrets live in the repo-root .env (shared with the Python jobs).
// On Vercel the file doesn't exist and the dashboard's variables are used instead.
const rootEnv = path.resolve(process.cwd(), "..", ".env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv); // never overrides variables already set

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    const [policy, ...safety] = securityHeaders({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, neonAuth: process.env.NEON_AUTH_BASE_URL,
      dev: process.env.NODE_ENV === "development",
    });
    // Private site: no indexing anywhere (SPEC §5.1). The public demo (§5.5) and the public
    // site (PUBLIC_SITE=1, §5.6) are indexable.
    const open = process.env.DEMO_MODE === "1" || process.env.PUBLIC_SITE === "1";
    const robots = open ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [
      { source: "/:path*", headers: [...safety, ...robots] },
      // A header set here replaces the route's own, and streamers' pictures have a stricter policy.
      { source: "/((?!api/stream-picture/).*)", headers: [policy] },
    ];
  },
};

// Error tracking (SPEC §5.9). Source maps are uploaded only when SENTRY_AUTH_TOKEN is set (on
// Vercel), so stack traces show the original code; otherwise the build makes no Sentry calls.
const uploadMaps = !!process.env.SENTRY_AUTH_TOKEN;
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI || !uploadMaps,
  telemetry: false,
  sourcemaps: { disable: !uploadMaps, deleteSourcemapsAfterUpload: true },
  widenClientFileUpload: uploadMaps,
});
