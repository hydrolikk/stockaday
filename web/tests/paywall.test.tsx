import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ open: false }));
vi.mock("@/lib/viewer", () => ({ signupsOpen: async () => state.open }));
vi.mock("@/components/PageLink", () => ({ PageLink: (p: { href: string; children: React.ReactNode }) => <a href={p.href}>{p.children}</a> }));

const { Paywall } = await import("@/components/Paywall");
type Viewer = Parameters<typeof Paywall>[0]["viewer"];

const visitor: Viewer = { accounts: true, user: null, account: null, admin: false, premium: false };
const player = (approved: boolean) => ({
  ...visitor, user: { id: "u", email: "u@example.com" }, account: { approved },
}) as unknown as Viewer;
const show = async (viewer: Viewer) => renderToStaticMarkup(await Paywall({ viewer, title: "Screener" }));

// The offer on a members-only page follows the sign-ups switch in /admin (SPEC §5.6).
describe("Paywall", () => {
  beforeEach(() => { vi.stubEnv("PLAN_PRICE_LABEL", "$9 CAD a month"); state.open = false; });

  it("says memberships are by invitation before a visitor registers, without the offer", async () => {
    const html = await show(visitor);
    expect(html).toContain("invitation-only for now");
    expect(html).toContain("Join the waiting list");
    expect(html).not.toContain("$9 CAD a month");
  });

  it("tells a waiting player they are on the list, and no approved one", async () => {
    expect(await show(player(false))).toContain("You are on the waiting list.");
    const approved = await show(player(true));
    expect(approved).not.toContain("invitation-only");
    expect(approved).toContain("$9 CAD a month, cancel any time.");
  });

  it("makes the normal offer once sign-ups are open", async () => {
    state.open = true;
    const html = await show(visitor);
    expect(html).not.toContain("invitation-only");
    expect(html).not.toContain("waiting list");
    expect(html).toContain("$9 CAD a month, cancel any time.");
    expect(html).toContain("See membership");
  });
});
