import "server-only";
import { type NeonAuth, createNeonAuth } from "@neon/auth/next/server";

// Neon Auth (managed Better Auth, SPEC §5.6): logins, sessions and passwords live in Neon.
// Created on first use, so a site without NEON_AUTH_BASE_URL (the demo, or before accounts
// are set up) never needs it.
let instance: NeonAuth | undefined;

export function neonAuth(): NeonAuth {
  instance ??= createNeonAuth({
    baseUrl: process.env.NEON_AUTH_BASE_URL ?? "",
    cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET ?? "" },
  });
  return instance;
}
