// Shared Sentry settings (SPEC §5.9): errors only, no performance tracing, and no personal data
// (no IP addresses, cookies or request bodies). Without a DSN Sentry stays off, as in
// development, the e2e tests and the demo unless it sets one.
export function sentryOptions(dsn: string | undefined) {
  return {
    dsn,
    enabled: !!dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    sendDefaultPii: false,
    tracesSampleRate: 0,
  };
}
