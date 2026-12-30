// What browsers are told to refuse on our pages (SPEC §5.1). Set on every answer by next.config.ts.
// Pure, unit-tested.

type Options = { dsn?: string; neonAuth?: string; dev?: boolean };

/** The origin of an address, without the key or the path in it; null when there is none. */
function originOf(address: string | undefined): string | null {
  if (!address) return null;
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
}

/**
 * Scripts, styles and requests stay on our own address, except error reports (Sentry's `dsn`) and asking
 * for an emailed code (`neonAuth`, lib/authClient.ts); pictures may come from any https address (the
 * Lifestyle covers, which an admin pastes). No other site may show our pages in a frame, so nobody can
 * lay something over our buttons. Next.js puts small scripts in the page itself, hence 'unsafe-inline'.
 */
export function contentPolicy({ dsn, neonAuth, dev = false }: Options = {}): string {
  const calls = ["'self'", originOf(dsn), originOf(neonAuth), dev && "ws:"].filter(Boolean).join(" ");
  // In development Next.js needs eval and a socket, and the visit counter loads Vercel's debug script.
  const devScripts = dev ? " 'unsafe-eval' https://va.vercel-scripts.com" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${devScripts}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src ${calls}`,
    "object-src 'none'",
    "base-uri 'self'",
    // Subscribing and managing billing send the visitor from our form to Stripe.
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** The policy first: next.config.ts leaves it out where a route has a stricter one. */
export function securityHeaders(options?: Options): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" }, // the same, for older browsers
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  ];
}
