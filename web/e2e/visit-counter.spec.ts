import { expect, test } from "@playwright/test";
import { VISIT_COUNTER } from "./env";

// Vercel Web Analytics (SPEC §5.1): its addresses skip the password, so visitors without it are
// counted. Vercel answers them; here nothing does, so a 404 means that the check let them through.
test("the visit counter works without the password, and opens nothing else", async ({ page, request }) => {
  for (const path of ["/lifestyle", "/login"]) {
    const script = page.waitForResponse((r) => r.url().endsWith("/script.js"));
    await page.goto(path);
    expect(new URL((await script).url()).pathname).toBe(`/${VISIT_COUNTER}/script.js`);
    expect((await script).status()).toBe(404);
  }
  for (const file of ["view", "event", "session"]) {
    expect((await request.post(`/${VISIT_COUNTER}/${file}`, { data: {}, maxRedirects: 0 })).status(), file).toBe(404);
  }
  for (const path of [`/${VISIT_COUNTER}`, `/${VISIT_COUNTER}/other`, `/${VISIT_COUNTER}/view/market`, "/market"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(res.headers().location, path).toContain("/login?next=");
  }
});
