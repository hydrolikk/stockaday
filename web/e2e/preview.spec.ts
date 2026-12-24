import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs, withDb } from "./helpers";

// An admin sees the site as a guest, a free account, a paying member or a streamer (SPEC §5.6).

const bar = (page: Page) => page.getByTestId("preview-bar");
/** Switches the view from the bar, and waits until the page is drawn again. */
async function switchTo(page: Page, label: string) {
  await bar(page).getByRole("combobox").selectOption({ label });
  await expect(bar(page)).toHaveAttribute("aria-busy", "false");
  await expect(bar(page).getByRole("combobox").locator("option:checked")).toHaveText(label);
}
/** Opens /admin and picks a view there, which leads to the homepage. */
async function start(page: Page, label: string) {
  await page.goto("/admin");
  await page.getByTestId("view-as").getByRole("button", { name: label }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(bar(page)).toBeVisible();
}

test("as a guest: the visitor's site, with the admin pages still open", async ({ page }, info) => {
  await login(page, "/admin", { as: ADMIN_EMAIL });
  await expect(bar(page)).toHaveCount(0);
  await page.getByTestId("view-as").locator("..").screenshot({ path: `e2e/screenshots/preview-admin-${info.project.name}.png` });
  await start(page, "Guest");
  await expect(page.getByTestId("auth-links")).toBeVisible();
  await expect(page.getByTestId("archive-link")).toHaveCount(0);
  await expect(page.getByTestId("vote-box")).toContainText(/log in|register/i);
  await page.screenshot({ path: `e2e/screenshots/preview-guest-${info.project.name}.png` });

  await page.goto("/past-picks");
  await expect(page.getByTestId("paywall")).toBeVisible();
  expect((await page.request.get("/api/search?q=KO")).status()).toBe(401);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=\/account$/);

  // Every admin page is one click away, and its buttons work.
  await bar(page).getByRole("link", { name: "Admin" }).click();
  await page.waitForURL("**/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Admin" })).toBeVisible();
  await expect(page.getByTestId("view-as").getByRole("button", { name: "Guest" })).toHaveAttribute("aria-pressed", "true");
  for (const path of ["/admin/articles", "/admin/lifestyle"]) expect((await page.goto(path))?.status(), path).toBe(200);
  const email = `previewed-${info.project.name}@example.com`;
  await withDb((db) => db`
    INSERT INTO app_users (user_id, email) VALUES (${`fake:${email}`}, ${email})
    ON CONFLICT (user_id) DO UPDATE SET premium_override = false`);
  expect((await page.goto(`/admin/users/${encodeURIComponent(`fake:${email}`)}`))?.status()).toBe(200);
  await page.goto(`/admin?q=${encodeURIComponent(email)}`);
  await page.getByRole("button", { name: `Grant free access to ${email}` }).click();
  await expect(page.getByRole("button", { name: `Remove free access for ${email}` })).toBeVisible();

  // Stopping brings the admin's own site back.
  await bar(page).getByRole("button", { name: "Stop" }).click();
  await expect(bar(page)).toHaveCount(0);
  await page.goto("/past-picks");
  await expect(page.getByTestId("paywall")).toHaveCount(0);
  await expect(page.getByTestId("archive-link")).toBeVisible();
});

test("the bar switches the page you are on: free, paying, streamer", async ({ page }, info) => {
  await login(page, "/admin", { as: ADMIN_EMAIL });
  await start(page, "Free account");
  await expect(page.getByTestId("auth-links")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Unlock every stock" })).toBeVisible();
  await page.goto("/account");
  await expect(page.getByTestId("plan")).toHaveText("Free");
  await expect(page.getByRole("main")).toContainText(ADMIN_EMAIL);

  await switchTo(page, "Paying member");
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByTestId("plan")).toHaveText("Member");
  await expect(page.getByRole("main")).toContainText("Renews");
  await expect(page.getByTestId("archive-link")).toBeVisible();
  // Billing stops short of Stripe.
  await page.getByRole("button", { name: "Manage billing" }).click();
  await expect(page.getByTestId("flash")).toContainText("Payments are off");

  await switchTo(page, "Streamer");
  await expect(page.getByTestId("plan")).toHaveText("Streamer");
  await expect(page.getByTestId("picture-panel")).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage billing" })).toHaveCount(0);
  await page.goto("/pricing");
  await expect(page.getByTestId("already-member")).toContainText("Streamer plan");

  // A guest has no account page: the switch leads where a guest would land, and back.
  await page.goto("/account");
  await bar(page).getByRole("combobox").selectOption({ label: "Guest" });
  await page.waitForURL("**/auth/sign-in?next=/account");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await switchTo(page, "Free account");
  await page.waitForURL("**/account");
  await expect(page.getByTestId("plan")).toHaveText("Free");

  // Nothing of it reached the admin's own account.
  const [row] = await withDb((db) => db`
    SELECT streamer, subscription_status, stripe_customer_id FROM app_users WHERE user_id = ${`fake:${ADMIN_EMAIL}`}`);
  expect(row).toMatchObject({ streamer: false, subscription_status: null, stripe_customer_id: null });
  if (info.project.name !== "phone") return;
  for (const width of [412, 400, 360, 356, 355, 320]) {
    await page.setViewportSize({ width, height: 740 });
    const box = (await bar(page).boundingBox())!;
    expect(box.x, `${width}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${width}`).toBeLessThanOrEqual(width);
    expect(box.height, `${width}`).toBeLessThan(52);
    expect(await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth), `${width}`).toBe(true);
  }
});

test("as a streamer: side pictures can be tried, and show only in that view", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "one admin account, shared by both projects");
  const ctx = await browser.newContext({ viewport: { width: 1905, height: 945 } });
  const page = await ctx.newPage();
  await login(page, "/admin", { as: ADMIN_EMAIL });
  const id = `fake:${ADMIN_EMAIL}`;
  await withDb((db) => db`DELETE FROM stream_pictures WHERE user_id = ${id}`);
  await start(page, "Streamer");
  await page.goto("/account");
  const base64 = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 400; c.height = 800;
    const x = c.getContext("2d")!;
    x.fillStyle = "#5b21b6"; x.fillRect(0, 0, 400, 800);
    x.fillStyle = "#fff"; x.font = "bold 44px Arial"; x.textAlign = "center"; x.fillText("SCHEDULE", 200, 110);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.getByTestId("picture-file-left").setInputFiles({ name: "left.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") });
  await expect(page.getByTestId("picture-reply")).toHaveText("The left picture is saved.");
  await page.goto("/stock/KO");
  const picture = page.getByTestId("stream-picture-left").getByRole("img");
  await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  const [p, b] = [(await picture.boundingBox())!, (await bar(page).boundingBox())!];
  expect(p.x + p.width).toBeLessThan(b.x); // the bar stays clear of it
  await page.screenshot({ path: "e2e/screenshots/preview-streamer-desktop.png", scale: "css" });

  await switchTo(page, "Paying member");
  await expect(page.getByTestId("stream-pictures")).toHaveCount(0);
  expect((await page.request.get("/api/stream-picture/left")).status()).toBe(404);
  await bar(page).getByRole("button", { name: "Stop" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByTestId("stream-pictures")).toHaveCount(0);
  await withDb((db) => db`DELETE FROM stream_pictures WHERE user_id = ${id}`);
  await ctx.close();
});

test("the cookie means nothing for anyone but an admin", async ({ page, context, baseURL }, info) => {
  const email = `forger-${info.project.name}@example.com`;
  for (const kind of ["member", "streamer"]) {
    await context.addCookies([{ name: "sad_view_as", value: kind, url: baseURL! }]);
    if (kind === "member") await login(page, "/account", { as: email });
    else await page.goto("/account");
    await expect(page.getByTestId("plan")).toHaveText("Free");
    await expect(bar(page)).toHaveCount(0);
    expect((await page.request.get("/api/search?q=KO")).status()).toBe(401);
    expect((await page.goto("/admin"))?.status()).toBe(404);
  }
  await signInAs(page, null);
  await page.goto("/past-picks");
  await expect(page.getByTestId("paywall")).toBeVisible();
  // Nor does a made-up one for the admin.
  await signInAs(page, ADMIN_EMAIL);
  await context.addCookies([{ name: "sad_view_as", value: "owner", url: baseURL! }]);
  await page.goto("/past-picks");
  await expect(page.getByTestId("paywall")).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
});

test("a preview never starts a payment", async ({ page, context, baseURL }, info) => {
  // Someone who may subscribe has the button on screen; the click then comes from an admin's preview.
  const email = `buyer-${info.project.name}@example.com`;
  await login(page, "/account", { as: email });
  await withDb((db) => db`UPDATE app_users SET approved = true, subscription_status = NULL WHERE user_id = ${`fake:${email}`}`);
  await page.goto("/pricing");
  await expect(page.getByRole("button", { name: "Become a member" })).toBeVisible();
  await signInAs(page, ADMIN_EMAIL);
  await context.addCookies([{ name: "sad_view_as", value: "free", url: baseURL! }]);
  await page.getByRole("button", { name: "Become a member" }).click();
  await page.waitForURL("**/account?checkout=preview");
  await expect(page.getByTestId("flash")).toContainText("Payments are off");
  const rows = await withDb((db) => db`
    SELECT 1 FROM app_users WHERE user_id IN (${`fake:${email}`}, ${`fake:${ADMIN_EMAIL}`}) AND subscription_status IS NOT NULL`);
  expect(rows).toHaveLength(0);
});
