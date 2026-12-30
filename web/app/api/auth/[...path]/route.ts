import { neonAuth } from "@/lib/neonAuth";
import { isCounted, shareOf, whenThereIsRoom } from "@/lib/neonLimits";
import { googleSignIn } from "@/lib/session";
import { authLimit, hit, tooManyResponse } from "@/lib/rateLimit";

// Neon Auth's endpoints (sign-up, sign-in, sessions), proxied through our own origin so its
// cookies are first-party (SPEC §5.6). Only the ones our own forms use are open: Neon Auth has many
// more (organizations, its admin tools, its API reference), and new ones come with its updates.
// Deleting only the sign-in, for one, would leave the votes, the email address and the subscription
// behind: accounts are deleted from the account page (lib/deleteAccount.ts), which removes everything.
const READS = new Set(["get-session"]);
// Signing in with Google: refused until the site turns it on.
const SOCIAL = "sign-in/social";
const SIGN_OUT = "sign-out";

type Ctx = { params: Promise<{ path: string[] }> };

// The path the toolkit forwards, not the address: "sign%2Din" there is "sign-in" here.
const asked = async (ctx: Ctx) => (await ctx.params).path.join("/");
const notHere = () => Response.json({ code: "NOT_FOUND", message: "There is nothing here." }, { status: 404 });
const noAccounts = () => Response.json({ error: "Accounts are not set up." }, { status: 404 });

export async function GET(request: Request, ctx: Ctx) {
  if (!process.env.NEON_AUTH_BASE_URL) return noAccounts();
  if (!READS.has(await asked(ctx))) return notHere();
  return neonAuth().handler().GET(request, ctx);
}

export async function POST(request: Request, ctx: Ctx) {
  if (!process.env.NEON_AUTH_BASE_URL) return noAccounts();
  const path = await asked(ctx);
  if (path === SOCIAL && !googleSignIn()) {
    return Response.json({ code: "GOOGLE_OFF", message: "Google sign-in is not available." }, { status: 404 });
  }
  if (path !== SOCIAL && path !== SIGN_OUT && !isCounted(path)) return notHere();
  if (path === SIGN_OUT) return neonAuth().handler().POST(request, ctx);
  // The per-IP auth limit, then the visitor's share of the count Neon Auth keeps for all of them.
  for (const limit of isCounted(path) ? [authLimit(), shareOf(path)] : [authLimit()]) {
    const verdict = await hit(limit, request.headers);
    if (!verdict.ok) return tooManyResponse(verdict);
  }
  const body = await request.text(); // read once, sent again if Neon Auth has no room yet
  const again = () => new Request(request.url, { method: "POST", headers: request.headers, body });
  return whenThereIsRoom(() => neonAuth().handler().POST(again(), ctx));
}
