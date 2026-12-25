import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/lib/neonAuth", () => ({ neonAuth: vi.fn() }));
const cancel = vi.fn();
vi.mock("@/lib/stripe", () => ({ fakeStripe: () => false, stripe: () => ({ subscriptions: { cancel } }) }));

// A database that keeps what a transaction deleted only if nothing in it fails.
const kept: string[] = [];
vi.mock("@/lib/accountsDb", () => ({
  accountsSql: () => ({
    begin: async (run: (tx: (q: TemplateStringsArray) => Promise<void>) => Promise<void>) => {
      const seen: string[] = [];
      await run(async (q) => { seen.push(/FROM (\w+)/.exec(q.join("?"))![1]); });
      kept.push(...seen);
    },
  }),
}));

const { closeAccount } = await import("@/lib/deleteAccount");
const account = { userId: "u1", email: "me@example.com", subscriptionId: "sub_1", subscriptionStatus: "active" };
const gone = vi.fn(async () => null as string | null);

beforeEach(() => {
  kept.length = 0;
  cancel.mockReset().mockResolvedValue({});
  gone.mockReset().mockResolvedValue(null);
});

describe("closing an account (SPEC §5.6)", () => {
  it("cancels the subscription, removes the sign-in and deletes the account with its invitation", async () => {
    expect(await closeAccount(account, gone)).toBeNull();
    expect(cancel).toHaveBeenCalledWith("sub_1");
    expect(kept).toEqual(["app_users", "invites"]);
  });

  it("touches nothing when Stripe refuses", async () => {
    cancel.mockRejectedValue(new Error("down"));
    expect(await closeAccount(account, gone)).toEqual({ by: "stripe", cancelled: false, why: "down" });
    expect(gone).not.toHaveBeenCalled();
    expect(kept).toEqual([]);
  });

  it("goes on when Stripe no longer knows the subscription, or it is over", async () => {
    cancel.mockRejectedValue(Object.assign(new Error("No such subscription"), { code: "resource_missing" }));
    expect(await closeAccount(account, gone)).toBeNull();
    cancel.mockClear();
    expect(await closeAccount({ ...account, subscriptionStatus: "canceled" }, gone)).toBeNull();
    expect(await closeAccount({ ...account, subscriptionId: null, subscriptionStatus: null }, gone)).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
  });

  it("keeps the account when the sign-in cannot be removed, and says the subscription is cancelled", async () => {
    gone.mockResolvedValue("no");
    expect(await closeAccount(account, gone)).toEqual({ by: "sign-in", cancelled: true, why: "no" });
    expect(await closeAccount({ ...account, subscriptionId: null }, gone)).toEqual({ by: "sign-in", cancelled: false, why: "no" });
    expect(kept).toEqual([]);
  });

  it("passes on any other failure", async () => {
    gone.mockRejectedValue(new Error("database gone"));
    await expect(closeAccount(account, gone)).rejects.toThrow("database gone");
    expect(kept).toEqual([]);
  });
});
