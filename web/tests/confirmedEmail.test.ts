import { beforeEach, describe, expect, it, vi } from "vitest";

// Votes and leaderboard names need a confirmed email (SPEC §5.11), whatever the page showed.
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/rateLimit", () => ({ TOO_MANY: "Too many tries", hit: async () => ({ ok: true }), voteLimit: () => ({}), authLimit: () => ({}) }));
const user = { id: "u1", email: "me@example.com", name: null, emailVerified: false, sessionStart: null };
const viewer = { user, account: { userId: "u1" }, accounts: true };
vi.mock("@/lib/viewer", () => ({ getViewer: async () => viewer, getRealViewer: async () => viewer }));
const confirmed = vi.fn();
vi.mock("@/lib/session", () => ({ emailVerifiedNow: () => confirmed(), sessionStillThere: async () => true, accountsEnabled: () => true }));
const castVote = vi.fn();
const setNickname = vi.fn();
vi.mock("@/lib/votes", () => ({ castVote, setNickname, voteState: async () => ({ open: true, votes: [] }) }));
vi.mock("@/lib/accountsDb", () => ({ accountsSql: vi.fn() }));
vi.mock("@/lib/db", () => ({ sql: vi.fn() }));
vi.mock("@/lib/neonAuth", () => ({ neonAuth: vi.fn() }));

const { voteOnToday } = await import("@/app/voteActions");
const { saveNickname } = await import("@/app/account/actions");
const today = new Date().toISOString().slice(0, 10);
const nameForm = (nickname: string) => { const f = new FormData(); f.set("nickname", nickname); return f; };

beforeEach(() => { castVote.mockReset(); setNickname.mockReset(); confirmed.mockReset().mockResolvedValue(false); });

describe("without a confirmed email", () => {
  it("a vote is refused", async () => {
    expect(await voteOnToday(today, 7, "up")).toMatchObject({ ok: false, error: expect.stringMatching(/^Confirm your email address first/) });
    expect(castVote).not.toHaveBeenCalled();
  });

  it("a leaderboard name is refused", async () => {
    const reply = await saveNickname({ ok: true, message: "", value: "" }, nameForm("Somebody"));
    expect(reply).toMatchObject({ ok: false, message: expect.stringMatching(/^Confirm your email address first/), value: "Somebody" });
    expect(setNickname).not.toHaveBeenCalled();
  });

  it("a name can still be cleared", async () => {
    expect(await saveNickname({ ok: true, message: "", value: "Old" }, nameForm(" "))).toMatchObject({ ok: true });
    expect(setNickname).toHaveBeenCalledWith("u1", null);
  });
});

it("with one, the vote goes through", async () => {
  confirmed.mockResolvedValue(true);
  expect(await voteOnToday(today, 7, "up")).toMatchObject({ ok: true });
  expect(castVote).toHaveBeenCalledWith("u1", today, 7, "up");
});
