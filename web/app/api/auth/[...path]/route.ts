import { neonAuth } from "@/lib/neonAuth";

// Neon Auth's endpoints (sign-up, sign-in, sessions), proxied through our own origin so its
// cookies are first-party (SPEC §5.6).
type Ctx = { params: Promise<{ path: string[] }> };

function handle(method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH") {
  return (request: Request, ctx: Ctx) => {
    if (!process.env.NEON_AUTH_BASE_URL) {
      return Response.json({ error: "Accounts are not set up." }, { status: 404 });
    }
    return neonAuth().handler()[method](request, ctx);
  };
}

export const GET = handle("GET");
export const POST = handle("POST");
export const PUT = handle("PUT");
export const DELETE = handle("DELETE");
export const PATCH = handle("PATCH");
