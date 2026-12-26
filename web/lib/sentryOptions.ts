import type { ExhaustiveDataCollection } from "@sentry/nextjs";

// What a report may hold besides the error itself: the page's address without its query, and the
// browser's name. Sentry collects everything it can unless told otherwise, so every kind of data is
// listed here: when an update adds one, `satisfies` fails the build until it is decided.
const dataCollection = {
  userInfo: false, // the IP address: neither read here nor worked out by Sentry
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent"] }, response: false },
  httpBodies: [], // what people type in forms
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5, // lines of our own code around the error
} satisfies ExhaustiveDataCollection;

// Shared Sentry settings (SPEC §5.9): errors only, no performance tracing, and no personal data
// (/privacy says so). Without a DSN Sentry stays off, as in development, the e2e tests and the demo
// unless it sets one.
export function sentryOptions(dsn: string | undefined) {
  return {
    dsn,
    enabled: !!dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: 0,
    dataCollection,
    // No trail of what the visitor did before the error: clicks, pages, console messages.
    maxBreadcrumbs: 0,
    // The browser sends nothing on a visit without an error: neither its count nor Sentry's statistics.
    sendClientReports: false,
    integrations: <T extends { name: string }>(defaults: T[]) => defaults.filter((i) => i.name !== "BrowserSession"),
  };
}
