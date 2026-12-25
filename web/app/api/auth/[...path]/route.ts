import { neonAuth } from "@/lib/neonAuth";
import { googleSignIn } from "@/lib/session";
import { authLimit, hit, tooManyResponse } from "@/lib/rateLimit";

// Neon Auth's endpoints (sign-up, sign-in, sessions), proxied through our own origin so its
// cookies are first-party (SPEC §5.6). Every POST that checks a password or sends or checks an
// emailed code counts against the per-IP auth limit.
const LIMITED = /\/(sign-in|sign-up|email-otp|forget-password|request-password-reset|reset-password|send-verification-email|verify-email)(\/|$)/;

// Signing in with, or linking, a Google account: refused until the site turns it on.
const SOCIAL = /\/(sign-in\/social|link-social)\/?$/;

// Removing only the sign-in would leave the votes, the email address and the subscription behind:
// accounts are deleted from the account page (lib/deleteAccount.ts), which removes everything.
const DELETION = /\/delete-user(\/|$)/;

type Ctx = { params: Promise<{ path: string[] }> };

function handle(method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH") {
  return async (request: Request, ctx: Ctx) => {
    if (!process.env.NEON_AUTH_BASE_URL) {
      return Response.json({ error: "Accounts are not set up." }, { status: 404 });
    }
    // The path the toolkit forwards, not the address: "sign%2Din" there is "sign-in" here.
    const path = `/${(await ctx.params).path.join("/")}`;
    if (SOCIAL.test(path) && !googleSignIn()) {
      return Response.json({ code: "GOOGLE_OFF", message: "Google sign-in is not available." }, { status: 404 });
    }
    if (DELETION.test(path)) {
      return Response.json({ code: "USE_ACCOUNT_PAGE", message: "Delete your account from your account page." }, { status: 404 });
    }
    if (method === "POST" && LIMITED.test(path)) {
      const verdict = await hit(authLimit(), request.headers);
      if (!verdict.ok) return tooManyResponse(verdict);
    }
    return neonAuth().handler()[method](request, ctx);
  };
}

export const GET = handle("GET");
export const POST = handle("POST");
export const PUT = handle("PUT");
export const DELETE = handle("DELETE");
export const PATCH = handle("PATCH");
