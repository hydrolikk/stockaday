import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// What the pages tell search engines and the apps that preview links (SPEC §5.8). This server runs
// as the private site, so nothing may be indexed here; tests/seo.test.ts covers the public one.

test("the homepage names the site, today's stock and its picture", async ({ page, request }) => {
  await login(page, "/");
  await expect(page).toHaveTitle("Stock A Day: one stock a day, explained");
  const ticker = await page.getByTestId("pick-banner").getAttribute("data-ticker");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", new RegExp(`^Today: .*\\(${ticker!.replace(".", "\\.")}\\)`));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https:\/\/stockaday\.app\/?$/);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Stock A Day: one stock a day, explained");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", "https://stockaday.app/og.png");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(ld["@graph"].map((x: { "@type": string }) => x["@type"])).toEqual(["Organization", "WebSite"]);
  const picture = await request.get("/og.png"); // without the password
  expect(picture.headers()["content-type"]).toBe("image/png");
});

test("open pages have their own title, description and address", async ({ page }) => {
  await login(page, "/market");
  const seen = new Set<string>();
  for (const path of ["/market", "/blog", "/lifestyle", "/leaderboard", "/pricing", "/about"]) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://stockaday.app${path}`);
    const about = await page.locator('meta[name="description"]').getAttribute("content");
    expect(await page.locator('meta[property="og:description"]').getAttribute("content")).toBe(about);
    seen.add(about!);
  }
  expect(seen.size).toBe(6);
});

test("the guide for AI assistants stays closed on the private site", async ({ page }) => {
  await login(page, "/");
  expect((await page.request.get("/llms.txt")).status()).toBe(404);
});
