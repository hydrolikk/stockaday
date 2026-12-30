import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MEMBER_EMAIL, SITE_PASSWORD } from "./env";
import { login, signInAs } from "./helpers";

// M15: password reset, email verification, legal pages, rate limits and the sitemap (SPEC §5.6,
// §5.8, §5.9). The fake email flows accept the code 123456.

/** A documentation-range IP of its own for each run, so rate-limit tests never share a bucket. */
function testIp(): string {
  // From the range kept for examples, wide enough that two tests never draw the same one.
  const part = () => Math.floor(Math.random() * 0x10000).toString(16);
  return `2001:db8::${part()}:${part()}:${part()}`;
}

/** Limits count per clock minute: start a test early in one, so its tries share a window. */
async function startOfMinute(page: Page) {
  const s = new Date().getUTCSeconds();
  if (s > 30) await page.waitForTimeout((61 - s) * 1000);
}

test.describe("M15: password reset", () => {
  test("ask for a code, then set a new password", async ({ page }, info) => {
    await login(page, "/auth/sign-in", { as: null });
    await page.getByRole("link", { name: "Forgot your password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await page.getByLabel("Email").fill(MEMBER_EMAIL);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await expect(page.getByTestId("flash")).toContainText(`If an account exists for ${MEMBER_EMAIL}`);

    await page.getByLabel("Code").fill("000000");
    await page.getByLabel("New password").fill("a-new-password");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.locator("#auth-error")).toHaveText(/That code is not right/);
    await page.screenshot({ path: `e2e/screenshots/m15-reset-${info.project.name}.png`, fullPage: true });

    await page.getByLabel("Code").fill("123456");
    await page.getByRole("button", { name: "Set new password" }).click();
    await page.waitForURL("**/auth/sign-in?reset=1");
    await expect(page.getByTestId("flash")).toHaveText(/Your password has been changed/);
  });
});

test.describe("M15: email verification", () => {
  test("a player confirms their email before choosing a name or paying", async ({ page }, info) => {
    const email = `unverified-${info.project.name}-${Date.now()}@example.com`;
    await login(page, "/account", { as: email });

    // Invited, so the only thing between them and the checkout is the unconfirmed address.
    await signInAs(page, ADMIN_EMAIL);
    await page.goto("/admin");
    await page.getByLabel("Email to invite").fill(email);
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByTestId("invites")).toContainText(email);

    await signInAs(page, email);
    await page.goto("/account");
    const box = page.getByTestId("verify-email");
    await expect(box).toBeVisible();
    await expect(page.getByText("(not confirmed)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Become a member" })).toHaveCount(0);

    // Nor a leaderboard name (§5.11).
    const name = page.getByTestId("nickname-form");
    await expect(name).toContainText("confirm your email address first");
    await name.getByLabel("Leaderboard name").fill("Early Bird");
    await name.getByRole("button", { name: "Save" }).click();
    await expect(name.getByRole("alert")).toHaveText(/^Confirm your email address first/);

    await box.getByRole("button", { name: "Email me a code" }).click();
    await box.getByLabel(`Code sent to ${email}`).fill("111111");
    await box.getByRole("button", { name: "Confirm" }).click();
    await expect(box.getByRole("alert")).toHaveText(/That code is not right/);
    await page.screenshot({ path: `e2e/screenshots/m15-verify-${info.project.name}.png`, fullPage: true });

    await box.getByLabel(`Code sent to ${email}`).fill("123456");
    await box.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByTestId("flash")).toHaveText(/your email address is confirmed/);
    await expect(page.getByTestId("verify-email")).toHaveCount(0);
    await expect(page.getByText("(confirmed)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Become a member" })).toBeVisible();
    await expect(name).not.toContainText("confirm your email");
    await expect(page.getByTestId("flash").getByRole("link", { name: "Vote on today’s stock" })).toHaveAttribute("href", "/#vote");
  });
});

test.describe("M15: legal pages", () => {
  test("terms, privacy and the disclaimer are linked from every page", async ({ page }, info) => {
    await login(page, "/", { as: null });
    const footer = page.getByRole("contentinfo");
    await footer.getByRole("link", { name: "Not investment advice" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Not investment advice" })).toBeVisible();
    await expect(page.getByText("The stock of the day is a random draw")).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/m15-disclaimer-${info.project.name}.png`, fullPage: true });

    await footer.getByRole("link", { name: "Terms" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
    await expect(page.getByText("Membership and billing")).toBeVisible();

    await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
    await expect(page.getByText("Who processes it for us")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "delivers those emails" })).toContainText("Resend");
    await page.screenshot({ path: `e2e/screenshots/m15-privacy-${info.project.name}.png`, fullPage: true });

    await page.goto("/auth/sign-up");
    await expect(page.getByText("By creating an account you agree to the")).toBeVisible();
  });
});

test.describe("M15: rate limits", () => {
  test("search answers 429 after 60 requests a minute from one address", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, "/");
    await startOfMinute(page);
    const headers = { "x-forwarded-for": testIp() };
    for (let i = 0; i < 60; i++) {
      expect((await page.request.get(`/api/search?q=k${i}`, { headers })).status()).toBe(200);
    }
    const blocked = await page.request.get("/api/search?q=ko", { headers });
    expect(blocked.status()).toBe(429);
    expect(Number(blocked.headers()["retry-after"])).toBeGreaterThan(0);
    // Another address is not affected.
    expect((await page.request.get("/api/search?q=ko", { headers: { "x-forwarded-for": testIp() } })).status())
      .toBe(200);
  });

  test("sign-in answers 429 after 10 tries a minute, and the form says so", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, "/auth/sign-in", { as: null });
    await startOfMinute(page);
    const ip = testIp();
    for (let i = 0; i < 10; i++) {
      const res = await page.request.post("/api/test/sign-in", {
        data: { email: "someone@example.com" }, headers: { "x-forwarded-for": ip },
      });
      expect(res.status()).toBe(200);
    }
    await signInAs(page, null); // those tries signed this browser in
    await page.reload();
    await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
    await page.getByLabel("Email").fill("someone@example.com");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.locator("#auth-error")).toHaveText("Too many tries. Wait a minute and try again.");
  });
});

test.describe("the private site's password page", () => {
  test("refuses even the right password after 10 tries from one address", async ({ page }, info) => {
    test.setTimeout(90_000);
    await startOfMinute(page);
    await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
    await page.goto("/login");
    const error = page.locator("#login-error");
    const enter = async (password: string) => {
      await page.getByLabel("Password").fill(password);
      const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/login"));
      await page.getByRole("button", { name: "Enter" }).click();
      await answered;
      await expect(page.getByRole("button", { name: "Enter" })).toBeEnabled();
    };
    for (let i = 0; i < 10; i++) {
      await enter(`guess-${i}`);
      await expect(error).toHaveText("Wrong password.");
    }
    await enter(SITE_PASSWORD);
    await expect(error).toHaveText(/^Too many tries\. Try again in \d+ minutes?\.$/);
    await page.screenshot({ path: `e2e/screenshots/login-too-many-${info.project.name}.png` });

    await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() }); // someone else gets in
    await page.getByLabel("Password").fill(SITE_PASSWORD);
    await page.getByRole("button", { name: "Enter" }).click();
    await page.waitForURL((u) => u.pathname === "/");
  });
});

test.describe("M15: sitemap", () => {
  test("the private site lists nothing and keeps crawlers out", async ({ page }) => {
    await login(page, "/", { as: null });
    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(sitemap.headers()["content-type"]).toContain("xml");
    expect(await sitemap.text()).not.toContain("<url>");
    const robots = await (await page.request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /");
  });
});
