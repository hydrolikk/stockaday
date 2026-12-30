import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs } from "./helpers";

// Anyone can write anything after the "?" of an address and send it as a link. A page then ignores what
// it does not know: it never breaks, and never shows a sentence that is not ours (SPEC §5.6, §5.11).

const ODD = ["constructor", "__proto__", "toString", "linked-constructor", "x".repeat(3000)];

test("odd words in an address never break a page", async ({ page }) => {
  await login(page, "/account");
  for (const word of ODD) {
    expect((await page.request.get(`/account?stream=${word}`)).status(), word).toBe(200);
  }
  await page.goto("/account?stream=linked-constructor");
  await expect(page.locator("#streaming")).toBeVisible();
  await expect(page.getByTestId("stream-flash")).toHaveCount(0);

  // A word written twice reaches the page as a list.
  const twice = (path: string, ...names: string[]) =>
    `${path}?${names.flatMap((n) => [`${n}=constructor`, `${n}=2`]).join("&")}`;
  for (const address of [
    twice("/login", "next"), twice("/account", "stream", "checkout", "verified", "verify"), twice("/leaderboard", "h", "s", "b"),
    twice("/screener", "sort", "sector", "cap", "page"), twice("/delete-account", "done"),
  ]) expect((await page.request.get(address)).status(), address).toBeLessThan(500);

  await signInAs(page, null);
  for (const address of [twice("/auth/sign-in", "next", "error", "reset"), twice("/auth/sign-up", "next"), twice("/auth/google", "next", "error")]) {
    expect((await page.request.get(address)).status(), address).toBeLessThan(500);
  }

  await signInAs(page, ADMIN_EMAIL);
  for (const address of [
    "/admin/lifestyle?error=constructor", "/admin/lifestyle?error=__proto__", twice("/admin/lifestyle", "error", "added"),
    twice("/admin", "q", "deleted"), twice("/admin/articles", "deleted"),
  ]) expect((await page.request.get(address)).status(), address).toBe(200);
  await page.goto("/admin/lifestyle?error=constructor");
  await expect(page.getByTestId("flash")).toHaveText("Something went wrong.");
});
