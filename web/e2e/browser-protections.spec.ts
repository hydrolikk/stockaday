import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL, PORT } from "./env";
import { login, signInAs } from "./helpers";

// What browsers are told to refuse on our pages (SPEC §5.1), and that nothing of ours is refused.

/** Everything the browser refused because of the rules, on each page opened from now on. */
async function refusals(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction("refused", (what: string) => { seen.push(what); });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      // Zod, inside the Neon Auth toolkit, tries whether it may generate code, and does without.
      if (e.blockedURI === "eval") return;
      (window as unknown as { refused: (s: string) => void }).refused(`${location.pathname}: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return seen;
}

test("no other site can show our pages inside its own", async ({ page }) => {
  for (const path of ["/login", "/privacy", "/api/auth/get-session"]) {
    const headers = (await page.request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
  }
  // Another site (127.0.0.1 is not localhost to a browser), with our page in a frame.
  await page.route("http://127.0.0.1:9/", (route) => route.fulfill({
    contentType: "text/html", body: `<iframe src="http://localhost:${PORT}/privacy"></iframe>`,
  }));
  await page.goto("http://127.0.0.1:9/");
  await expect.poll(() => page.frames()[1]?.url()).toMatch(/^chrome-error:/);
});

test("the site's own pages lose nothing to the rules", async ({ page }) => {
  const seen = await refusals(page);
  await page.route(/amazon\.com/, (route) => route.fulfill({ status: 200, contentType: "image/png", body: "" }));
  await login(page, "/");
  for (const path of [
    "/", "/stock/KO", "/market", "/leaderboard", "/past-picks", "/watchlist", "/notifications", "/account", "/blog",
    "/lifestyle", "/lifestyle/books", "/pricing", "/about", "/privacy",
  ]) {
    await page.goto(path);
    await page.waitForLoadState("load");
  }
  await signInAs(page, ADMIN_EMAIL);
  for (const path of ["/admin", "/admin/lifestyle", "/admin/articles"]) await page.goto(path);
  await signInAs(page, null);
  for (const path of ["/", "/auth/sign-in", "/auth/sign-up"]) await page.goto(path);
  // The check itself works: a script from elsewhere is refused, and seen.
  expect(seen).toEqual([]);
  await page.evaluate(() => { const s = document.createElement("script"); s.src = "https://example.com/x.js"; document.head.append(s); });
  await expect.poll(() => seen).toEqual(["/auth/sign-up: script-src-elem https://example.com/x.js"]);
});
