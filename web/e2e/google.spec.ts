import { type Page, expect, test } from "@playwright/test";
import { UNCONFIRMED_ADMIN_EMAIL } from "./env";
import { login } from "./helpers";

// Google sign-in (SPEC §5.6), with /api/test/google standing in for Google and Neon Auth. The
// exchange of Neon Auth's one-time code is tested with the real library in tests/googleReturn.

/** How the fake Google answers: an email to sign in as, or "error:<code>". */
async function googleSays(page: Page, outcome: string) {
  const url = new URL("/", page.url()).href; // the whole site: a page's own address would limit it to /auth/
  await page.context().addCookies([{ name: "sad_fake_google", value: encodeURIComponent(outcome), url }]);
}

test.describe("Google sign-in", () => {
  test("a new visitor joins with Google and lands on the page they wanted", async ({ page }, info) => {
    const email = `google-${info.project.name}-${Date.now()}@example.com`;
    await login(page, "/auth/sign-in?next=%2Fpricing", { as: null });
    const button = page.getByRole("button", { name: "Continue with Google" });
    await expect(button).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible(); // email and password stay
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: `e2e/screenshots/google-sign-in-${info.project.name}.png`, fullPage: true });

    await googleSays(page, email);
    await button.click();
    await page.waitForURL("**/pricing");
    await page.goto("/account");
    await expect(page.getByTestId("plan")).toHaveText("Free");
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText("(confirmed)")).toBeVisible(); // Google vouches for the address
    await expect(page.getByTestId("verify-email")).toHaveCount(0);
  });

  test("the register page offers it too, in the light theme's colours", async ({ page }, info) => {
    await page.addInitScript(() => localStorage.setItem("stockaday.theme", "light"));
    await login(page, "/auth/sign-up", { as: null });
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByText("By creating an account you agree")).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/google-sign-up-${info.project.name}.png`, fullPage: true });
  });

  test("an account whose email was never confirmed is not handed over", async ({ page }, info) => {
    await login(page, "/auth/sign-in?next=%2Fpricing", { as: null });
    await googleSays(page, "error:account_not_linked");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("the email was never confirmed");
    await page.screenshot({ path: `e2e/screenshots/google-not-confirmed-${info.project.name}.png`, fullPage: true });

    // Cancelling on Google's page, then trying again, still ends on the page they wanted.
    await googleSays(page, "error:access_denied");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(alert).toHaveText("You cancelled the Google sign-in.");
    await googleSays(page, `google-retry-${info.project.name}-${Date.now()}@example.com`);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL("**/pricing");
  });

  test("a text put in the address is never shown", async ({ page }) => {
    await login(page, "/auth/sign-in", { as: null });
    await page.goto("/auth/sign-in?error=Call%20555-0100");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(/^Google sign-in did not work/);
    await expect(page.getByText("555-0100")).toHaveCount(0);
  });

  test("the return page opens nothing by itself", async ({ page }) => {
    await login(page, "/auth/sign-in", { as: null });
    await page.goto("/auth/google?neon_auth_session_verifier=made-up");
    await expect(page).toHaveURL(/\/auth\/sign-in\?error=failed/);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });
});

test("an address on the admin list has no admin rights until it is confirmed", async ({ page }) => {
  await login(page, "/account", { as: UNCONFIRMED_ADMIN_EMAIL });
  await expect(page.getByTestId("plan")).toHaveText("Free");
  await page.getByTestId("menu-button").click();
  await expect(page.getByTestId("site-menu").getByRole("link", { name: "Account" })).toBeVisible();
  await expect(page.getByTestId("site-menu").getByRole("link", { name: "Admin" })).toHaveCount(0);
  expect((await page.goto("/admin"))?.status()).toBe(404);

  await page.goto("/account");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel(/^Code sent to/).fill("123456");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("plan")).toHaveText("Admin");
  expect((await page.goto("/admin"))?.status()).toBe(200);
});
