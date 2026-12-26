import { type Browser, type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs, withDb } from "./helpers";

// Streamers' pictures (SPEC §5.11): one on each side of the page, on their own screen only.
// The pictures are drawn here, so no real sponsor or person is in the repo.
const FULL_HD = { width: 1905, height: 945 }; // a maximised browser, without its bars

/** A made-up picture, drawn by the browser: a schedule or a sponsor. */
async function draw(page: Page, kind: "schedule" | "sponsor", width: number, height: number): Promise<Buffer> {
  const base64 = await page.evaluate(([kind, w, h]) => {
    const c = document.createElement("canvas");
    c.width = w as number; c.height = h as number;
    const x = c.getContext("2d")!;
    x.scale(c.width / 400, c.width / 400);
    const tall = c.height / (c.width / 400);
    const text = (s: string, y: number, size: number, color: string, at = 200, align: CanvasTextAlign = "center") => {
      x.font = `bold ${size}px Arial, sans-serif`; x.fillStyle = color; x.textAlign = align; x.fillText(s, at, y);
    };
    if (kind === "schedule") {
      const g = x.createLinearGradient(0, 0, 0, tall);
      g.addColorStop(0, "#5b21b6"); g.addColorStop(1, "#1e1b4b");
      x.fillStyle = g; x.fillRect(0, 0, 400, tall);
      text("SCHEDULE", 86, 50, "#fff"); text("Live at 7 pm", 124, 22, "#c4b5fd");
      ["MON Stock of the day", "TUE Earnings night", "WED Off", "THU Viewer picks", "FRI Week recap"].forEach((row, i) => {
        x.fillStyle = "rgba(255,255,255,.1)"; x.fillRect(28, 160 + i * 118, 344, 98);
        text(row.slice(0, 3), 200 + i * 118, 24, "#fde047", 48, "left"); text(row.slice(4), 236 + i * 118, 24, "#fff", 48, "left");
      });
    } else {
      x.fillStyle = "#0f766e"; x.fillRect(0, 0, 400, tall);
      x.fillStyle = "#fef3c7"; x.beginPath(); x.arc(200, 210, 104, 0, 7); x.fill();
      text(": )", 235, 80, "#111"); text("YOUR SPONSOR", 390, 42, "#fff"); text("or anything you like", 434, 24, "#ccfbf1");
    }
    return c.toDataURL("image/png").split(",")[1];
  }, [kind, width, height] as const);
  return Buffer.from(base64, "base64");
}

/** A signed-in streamer with a linked channel, on their account page in a full-HD window. */
async function streamer(browser: Browser, email: string, size = FULL_HD) {
  const id = `fake:${email}`;
  const ctx = await browser.newContext({ viewport: size, isMobile: false, hasTouch: false });
  const page = await ctx.newPage();
  await login(page, "/account", { as: email });
  await expect(page.getByTestId("picture-panel")).toHaveCount(0); // not a streamer yet
  await page.goto("/api/stream/twitch/connect?channel=nightstream_" + email.split("@")[0].replace(/\W/g, "_"));
  await withDb(async (db) => {
    await db`DELETE FROM stream_pictures WHERE user_id = ${id}`;
    await db`UPDATE app_users SET streamer = true, show_pictures = true WHERE user_id = ${id}`;
  });
  await page.goto("/account");
  return { id, ctx, page };
}

const upload = (page: Page, side: "left" | "right", name: string, buffer: Buffer, mimeType = "image/png") =>
  page.getByTestId(`picture-file-${side}`).setInputFiles({ name, mimeType, buffer });

const picture = (page: Page, side: "left" | "right") => page.getByTestId(`stream-picture-${side}`).getByRole("img");

/** The picture's place on screen, once it has loaded. */
async function place(page: Page, side: "left" | "right") {
  const img = picture(page, side);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  return (await img.boundingBox())!;
}

test("a streamer adds pictures; they fit every window and stay in view", async ({ browser }, info) => {
  const { ctx, page } = await streamer(browser, `pics-${info.project.name}@example.com`);
  const panel = page.getByTestId("picture-panel");
  await expect(panel.getByTestId("picture-space")).toContainText("Best size: 800 × 1600 px");
  await expect(page.getByTestId("stream-pictures")).toHaveCount(0);

  await upload(page, "left", "schedule.png", await draw(page, "schedule", 1600, 3200));
  await expect(panel.getByTestId("picture-reply")).toHaveText("The left picture is saved.");
  await upload(page, "right", "sponsor.png", await draw(page, "sponsor", 800, 1000));
  await expect(panel.getByTestId("picture-reply")).toHaveText("The right picture is saved.");
  await expect(page.getByTestId("stream-picture-left")).toContainText("Added by nightstream_pics_");
  await place(page, "left");
  await place(page, "right");
  await panel.scrollIntoViewIfNeeded();
  const shoot = info.project.name === "desktop"; // the phone project's window is full HD here too
  if (shoot) await page.screenshot({ path: "e2e/screenshots/stream-pictures-panel-desktop.png", scale: "css" });

  await page.goto("/stock/KO");
  for (const [width, height] of [[1905, 945], [2545, 1300], [1521, 730], [1440, 800]]) {
    await page.setViewportSize({ width, height });
    const content = (await page.locator("main.container").boundingBox())!;
    const [left, right] = [await place(page, "left"), await place(page, "right")];
    // Whole, in its own shape, beside the content, under the header and inside the window.
    expect(left.width / left.height, `${width} left shape`).toBeCloseTo(0.5, 1);
    expect(right.width / right.height, `${width} right shape`).toBeCloseTo(0.8, 1);
    expect(left.x).toBeGreaterThanOrEqual(15);
    expect(left.x + left.width).toBeLessThanOrEqual(content.x + 16 - 20);
    expect(right.x).toBeGreaterThanOrEqual(content.x + content.width - 16 + 20);
    expect(right.x + right.width).toBeLessThanOrEqual(width - 15);
    for (const box of [left, right]) {
      expect(box.y).toBeGreaterThanOrEqual(120);
      expect(box.y + box.height).toBeLessThanOrEqual(height - 16);
      // As large as the space allows, one way or the other.
      expect(Math.min(Math.min(480, (width - 1048) / 2 - 40) - box.width, height - 162 - box.height)).toBeLessThan(2);
    }
  }
  await page.setViewportSize(FULL_HD);
  await page.mouse.move(5, 5);
  await place(page, "left");
  if (shoot) await page.screenshot({ path: "e2e/screenshots/stream-pictures-stock-desktop.png", scale: "css" });

  // Scrolled down, with the section menu's full-width bar at the top, they haven't moved and nothing covers them.
  const before = await place(page, "left");
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  expect(await place(page, "left")).toEqual(before);
  const uncovered = () => page.evaluate(() => ["left", "right"].every((side) => {
    const img = document.querySelector(`[data-testid="stream-picture-${side}"] img`)!;
    const b = img.getBoundingClientRect();
    return [0.02, 0.5, 0.98].every((f) => document.elementFromPoint(b.x + b.width / 2, b.y + b.height * f) === img);
  }));
  expect(await uncovered()).toBe(true);

  // Nor does the grey placeholder of a slow page.
  await page.evaluate(() => scrollTo(0, 0));
  await page.route("**/market**", async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.getByTestId("market-link").click();
  await expect(page.getByTestId("page-loading")).toBeVisible();
  expect(await uncovered()).toBe(true);
  await page.waitForURL("**/market");
  await expect(picture(page, "left")).toBeVisible();

  // Too narrow to read: hidden.
  await page.setViewportSize({ width: 1366, height: 650 });
  await expect(picture(page, "left")).toBeHidden();
  await ctx.close();
});

test("the panel measures the window, and switches, replaces and removes", async ({ browser }, info) => {
  const { id, ctx, page } = await streamer(browser, `panel-${info.project.name}@example.com`);
  const panel = page.getByTestId("picture-panel");
  const reply = panel.getByTestId("picture-reply");

  // The space it announces is the one a picture gets.
  await upload(page, "left", "tall.png", await draw(page, "schedule", 100, 1000));
  await expect(reply).toHaveText("The left picture is saved.");
  const said = (await panel.getByTestId("picture-space").textContent())!.match(/(\d+) × (\d+) px on each side/)!;
  expect(Math.abs((await place(page, "left")).height - Number(said[2]))).toBeLessThanOrEqual(1);
  await upload(page, "left", "wide.png", await draw(page, "sponsor", 1000, 100));
  await expect.poll(async () => Math.abs((await place(page, "left")).width - Number(said[1]))).toBeLessThanOrEqual(1);
  await expect(panel.getByTestId("picture-card-left").getByRole("button", { name: "Replace the left picture" })).toBeEnabled();

  // A big picture is stored small, as WebP, whatever it came as.
  await upload(page, "right", "huge.png", await draw(page, "sponsor", 4000, 5000));
  await expect(reply).toHaveText("The right picture is saved.");
  const [row] = await withDb((db) => db`
    SELECT mime, width, height, length(bytes) AS size FROM stream_pictures WHERE user_id = ${id} AND side = 'right'`);
  expect(row).toMatchObject({ mime: "image/webp", width: 960, height: 1200 });
  expect(row.size).toBeLessThan(700_000);

  // A small one gets a word of warning; a file that isn't a picture is refused.
  await upload(page, "right", "small.png", await draw(page, "sponsor", 120, 150));
  await expect(panel.getByTestId("picture-card-right")).toContainText("only 120 × 150 px");
  await upload(page, "right", "notes.png", Buffer.from("not a picture"));
  await expect(reply).toContainText("can't be read as a picture");
  await expect(picture(page, "right")).toBeVisible(); // the old one stays

  // The switch hides both without deleting them.
  await panel.getByRole("checkbox", { name: "Show my pictures" }).uncheck();
  await expect(reply).toHaveText("Your pictures are hidden.");
  await expect(page.getByTestId("stream-pictures")).toHaveCount(0);
  await page.reload();
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await panel.getByRole("checkbox").check();
  await expect(picture(page, "left")).toBeVisible();

  await panel.getByRole("button", { name: "Remove the left picture" }).click();
  await expect(reply).toHaveText("The left picture is removed.");
  await expect(page.getByTestId("stream-picture-left")).toHaveCount(0);
  await expect(picture(page, "right")).toBeVisible();

  // A narrow window: it says why nothing shows.
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(panel.getByTestId("picture-space")).toContainText("This window is too narrow: the pictures show from 1,440 px wide.");

  // Unlinking the channel ends the plan and deletes the pictures.
  await page.getByTestId("stream-row-twitch").getByRole("button", { name: "Unlink" }).click();
  await expect(page.getByTestId("plan")).toHaveText("Free");
  await expect(panel).toHaveCount(0);
  expect((await withDb((db) => db`SELECT 1 FROM stream_pictures WHERE user_id = ${id}`)).length).toBe(0);
  await ctx.close();
});

test("only the streamer and the admin can load a picture; the admin can remove it", async ({ browser, page }, info) => {
  const { id, ctx, page: theirs } = await streamer(browser, `owner-${info.project.name}@example.com`);
  await upload(theirs, "left", "schedule.png", await draw(theirs, "schedule", 800, 1600));
  await expect(theirs.getByTestId("picture-reply")).toHaveText("The left picture is saved.");
  const own = await theirs.request.get("/api/stream-picture/left");
  expect(own.status()).toBe(200);
  expect(own.headers()).toMatchObject({ "content-type": "image/webp", "x-content-type-options": "nosniff" });
  expect(own.headers()["cache-control"]).toContain("private");
  expect(own.headers()["content-security-policy"]).toBe("default-src 'none'; sandbox"); // stricter than the pages'
  expect((await theirs.request.get("/api/stream-picture/right")).status()).toBe(404);
  expect((await theirs.request.get("/api/stream-picture/top")).status()).toBe(404);

  // Another player, signed in, with a member's access: nothing on their pages, nothing at the address.
  await login(page, "/stock/KO");
  await expect(page.getByTestId("stream-pictures")).toHaveCount(0);
  const asked = `/api/stream-picture/left?user=${encodeURIComponent(id)}`;
  expect((await page.request.get("/api/stream-picture/left")).status()).toBe(404);
  expect((await page.request.get(asked)).status()).toBe(404);

  await signInAs(page, ADMIN_EMAIL);
  expect((await page.request.get(asked)).status()).toBe(200);
  await page.goto(`/admin/users/${encodeURIComponent(id)}`);
  const card = page.getByTestId("admin-picture-left");
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.getByRole("img").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await page.getByTestId("streamer-tool").screenshot({ path: `e2e/screenshots/stream-pictures-admin-${info.project.name}.png` });
  await card.getByRole("button", { name: "Remove the left picture" }).click();
  await expect(card).toHaveCount(0);
  await theirs.reload();
  await expect(theirs.getByTestId("stream-pictures")).toHaveCount(0);
  await ctx.close();
});

test("on a phone, the panel fits and says where the pictures show", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the phone layout");
  const email = "phone-pics@example.com";
  await login(page, "/account", { as: email });
  await page.goto("/api/stream/twitch/connect?channel=phone_pics");
  await withDb((db) => db`UPDATE app_users SET streamer = true WHERE user_id = ${`fake:${email}`}`);
  await page.goto("/account");
  const panel = page.getByTestId("picture-panel");
  await upload(page, "left", "schedule.png", await draw(page, "schedule", 800, 1600));
  await expect(panel.getByTestId("picture-reply")).toHaveText("The left picture is saved.");
  await expect(panel.getByTestId("picture-space")).toContainText("too narrow");
  await expect(picture(page, "left")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: "e2e/screenshots/stream-pictures-panel-phone.png" });
});
