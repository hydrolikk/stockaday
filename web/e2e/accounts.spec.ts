import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL, PLAN_PRICE_LABEL } from "./env";
import { login, openTodaysStock, signInAs } from "./helpers";

// M13: accounts and paid access (SPEC §5.6), on the fake sign-in and fake Stripe. Each project
// uses its own new accounts, so the desktop and phone runs never share one.

/** The header's links sit on the logo's line and nothing spills sideways, down to a 320 px phone. */
async function headerFitsOneLine(page: Page) {
  for (const width of [page.viewportSize()!.width, 360, 320]) {
    if (width > 640) continue;
    await page.setViewportSize({ width, height: page.viewportSize()!.height });
    const [logo, links] = await Promise.all([
      page.getByTestId("logo").boundingBox(), page.getByTestId("header-actions").boundingBox(),
    ]);
    expect(Math.abs(logo!.y + logo!.height / 2 - (links!.y + links!.height / 2))).toBeLessThan(8);
    expect(links!.x + links!.width).toBeLessThanOrEqual(width);
    // Charts size themselves from a resize callback, which a slow machine runs a beat after the
    // resize: check once the page has caught up.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
}

test.describe("M13: free visitors", () => {
  test.beforeEach(async ({ page }) => login(page, "/", { as: null }));

  test("see the stock of the day and nothing else", async ({ page }, info) => {
    const header = page.getByRole("banner");
    const bar = header.getByTestId("auth-links");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "Register" })).toBeVisible();
    // Log in is beside it on wide screens; on phones it is the menu's first item.
    if (info.project.name === "desktop") {
      await expect(bar.getByRole("link", { name: "Log in" })).toBeVisible();
    } else {
      await expect(bar.getByRole("link", { name: "Log in" })).toBeHidden();
      await header.getByTestId("menu-button").click();
      await expect(header.getByTestId("site-menu").getByRole("link").first()).toHaveText("Log in");
      await page.keyboard.press("Escape");
    }
    await expect(header.getByRole("link", { name: "Unlock every stock" })).toHaveCount(0);
    await page.screenshot({ path: `e2e/screenshots/header-visitor-${info.project.name}.png` });
    await headerFitsOneLine(page);
    await page.setViewportSize(info.project.use.viewport!);
    await expect(header.getByRole("link", { name: "Archive" })).toHaveCount(0);
    await expect(page.getByRole("combobox")).toHaveCount(0);

    await openTodaysStock(page);
    await expect(page.getByTestId("paywall")).toHaveCount(0);
    await expect(page.getByTestId("price-chart")).toBeVisible();

    // Never today's in the tests: featured in the last year, and none of them picks it.
    await page.goto("/stock/BRK.B");
    await expect(page.getByTestId("paywall")).toBeVisible();
    await expect(page.getByTestId("price-chart")).toHaveCount(0);
    // Memberships are closed in the tests: said here, before anyone registers for one.
    await expect(page.getByTestId("invitation-only")).toContainText("invitation-only for now");
    await expect(page.getByText(`${PLAN_PRICE_LABEL}, cancel any time.`)).toHaveCount(0);
    await expect(page.getByTestId("paywall").getByRole("link", { name: "Join the waiting list" }))
      .toHaveAttribute("href", "/auth/sign-up?next=/pricing");
    await page.screenshot({ path: `e2e/screenshots/m13-paywall-${info.project.name}.png`, fullPage: true });

    await page.goto("/past-picks");
    await expect(page.getByTestId("paywall")).toBeVisible();
    await expect(page.getByTestId("past-picks")).toHaveCount(0);

    const search = await page.request.get("/api/search?q=coca");
    expect(search.status()).toBe(401);
  });

  test("the pricing page says memberships are by invitation before asking for an account", async ({ page }, info) => {
    await page.goto("/pricing");
    await expect(page.getByTestId("price")).toHaveText(PLAN_PRICE_LABEL);
    await expect(page.getByTestId("terms-line")).toContainText("By invitation only for now."); // beside the price
    await expect(page.getByTestId("invitation-only")).toContainText("Memberships are invitation-only for now");
    await expect(page.getByRole("link", { name: "Join the waiting list" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveCount(0);
    await page.screenshot({ path: `e2e/screenshots/m13-pricing-${info.project.name}.png`, fullPage: true });
  });

  test("the admin dashboard is not found", async ({ page }) => {
    const res = await page.goto("/admin");
    expect(res?.status()).toBe(404);
  });
});

test.describe("M13: members", () => {
  test("a member sees every stock, the search and the past picks", async ({ page }, info) => {
    await login(page, "/stock/KO");
    await expect(page.getByTestId("paywall")).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: "Archive" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Unlock every stock" })).toHaveCount(0);
    await page.screenshot({ path: `e2e/screenshots/header-member-${info.project.name}.png` });
    await page.getByTestId("menu-button").click();
    await expect(page.getByTestId("site-menu").getByRole("link", { name: "Account" })).toBeVisible();
    await expect(page.getByTestId("site-menu").getByRole("link", { name: "Admin" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    expect((await page.request.get("/api/search?q=coca")).status()).toBe(200);
    await page.goto("/account");
    await expect(page.getByTestId("plan")).toHaveText("Member (free access)");
  });

  test("a paying member's account shows the renewal and billing", async ({ page }) => {
    await login(page, "/account", { as: "payer@example.com" });
    await expect(page.getByTestId("plan")).toHaveText("Member");
    await expect(page.getByText("5 Jan 2027")).toBeVisible();
    await expect(page.getByRole("button", { name: "Manage billing" })).toBeVisible();
  });
});

test.describe("M13: sign up, approval and subscription", () => {
  test("sign up, wait for an invitation, subscribe, then cancel", async ({ page }, info) => {
    const email = `newbie-${info.project.name}-${Date.now()}@example.com`;

    // 1. Sign up while sign-ups are closed: a free account on the waiting list.
    await login(page, "/", { as: null });
    await page.getByRole("banner").getByRole("link", { name: "Register" }).click();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/account");
    await expect(page.getByTestId("plan")).toHaveText("Free");
    await expect(page.getByTestId("waitlist")).toContainText("you are on the waiting list");
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: "Unlock every stock" })).toBeVisible();
    await expect(header.getByTestId("auth-links")).toHaveCount(0);
    await page.getByTestId("menu-button").click();
    await expect(page.getByTestId("site-menu").getByRole("link", { name: "Account" })).toBeVisible();
    await expect(page.getByTestId("site-menu").getByRole("link", { name: "Membership" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/");
    await page.screenshot({ path: `e2e/screenshots/header-free-${info.project.name}.png` });
    await headerFitsOneLine(page);
    await page.setViewportSize(info.project.use.viewport!);
    await page.goto("/account");
    await expect(page.getByRole("button", { name: "Become a member" })).toHaveCount(0);
    await page.screenshot({ path: `e2e/screenshots/m13-account-waiting-${info.project.name}.png`, fullPage: true });

    // 2. The admin invites that address, which approves the account at once.
    await signInAs(page, ADMIN_EMAIL);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();
    await page.getByLabel("Email to invite").fill(email);
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByTestId("invites")).toContainText(email);
    const row = page.locator(`tr[data-email="${email}"]`);
    await expect(row.getByRole("button", { name: `Revoke approval for ${email}` })).toBeVisible();
    await expect(page.getByTestId("job-health")).toBeVisible();
    await page.getByLabel("Search users").fill("example.com");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByTestId("users")).toContainText("payer@example.com");
    await page.screenshot({ path: `e2e/screenshots/m13-admin-${info.project.name}.png`, fullPage: true });

    // 3. Back as the new user: subscribe through the (fake) checkout.
    await signInAs(page, email);
    await page.goto("/pricing");
    await page.getByRole("button", { name: "Become a member" }).click();
    await page.waitForURL("**/account?checkout=success");
    await expect(page.getByTestId("plan")).toHaveText("Member");
    await expect(page.getByText("every stock is now open to you")).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/m13-account-member-${info.project.name}.png`, fullPage: true });
    await page.goto("/stock/BRK.B");
    await expect(page.getByTestId("paywall")).toHaveCount(0);

    // 4. Cancel through the (fake) billing portal: back to free.
    await page.goto("/account");
    await page.getByRole("button", { name: "Manage billing" }).click();
    await expect(page.getByTestId("plan")).toHaveText("Free (subscription ended)");
  });

  test("an admin can grant free access", async ({ page }, info) => {
    const email = `friend-${info.project.name}-${Date.now()}@example.com`;
    await login(page, "/account", { as: email });
    await expect(page.getByTestId("plan")).toHaveText("Free");

    await signInAs(page, ADMIN_EMAIL);
    await page.goto(`/admin?q=${encodeURIComponent(email)}`);
    await page.getByRole("button", { name: `Grant free access to ${email}` }).click();
    await expect(page.getByRole("button", { name: `Remove free access for ${email}` })).toBeVisible();

    await signInAs(page, email);
    await page.goto("/account");
    await expect(page.getByTestId("plan")).toHaveText("Member (free access)");
  });
});
