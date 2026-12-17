import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentryOptions";

// Error tracking in the browser (SPEC §5.9). NEXT_PUBLIC_SENTRY_DSN is baked in at build time;
// without it Sentry stays off.
Sentry.init(sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN));

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
