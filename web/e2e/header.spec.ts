import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs } from "./helpers";

// The header (SPEC §5.4): the logo and the account links and menu on one bar, and under it a tab
// strip that scrolls sideways when the tabs don't fit, never the page.

async function layout(page: Page) {
  return page.getByRole("banner").evaluate((header) => {
    const box = (el: Element | null) => el?.getBoundingClientRect().toJSON() ?? null;
    const strip = header.querySelector("[data-testid=header-tabs]")!;
    return {
      // The header's own overflow: the page below may still be resizing its chart.
      overflow: header.scrollWidth - window.innerWidth,
      bar: box(header.querySelector("[data-testid=header-row]")),
      logo: box(header.querySelector("[data-testid=logo]")),
      mark: box(header.querySelector("[data-testid=logo] svg")),
      wordmark: parseFloat(getComputedStyle(header.querySelector("[data-wordmark]")!).fontSize),
      actions: box(header.querySelector("[data-testid=header-actions]")),
      strip: box(strip),
      stripScrolls: strip.scrollWidth > strip.clientWidth + 1,
    };
  });
}

const middle = (b: { y: number; height: number }) => b.y + b.height / 2;

for (const who of [
  { name: "admin", as: ADMIN_EMAIL }, { name: "member", as: undefined }, { name: "visitor", as: null },
  { name: "free", as: "header-free@example.com" },
]) {
  test(`the ${who.name} header fits from 1280 down to 360 px`, async ({ page }) => {
    test.skip(test.info().project.name !== "desktop", "the desktop window is resized; phones have their own test");
    await login(page, "/", who.as === undefined ? {} : { as: who.as });
    for (const width of [1280, 1000, 760, 640, 481, 480, 412, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const s = await layout(page);
      expect(s.overflow, `header overflow at ${width}px`).toBeLessThanOrEqual(0);
      // The page too, once its chart has followed the window.
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `page at ${width}px` })
        .toBeLessThanOrEqual(width);
      // The logo and the links share the bar; the tabs sit under it, inside the window.
      expect(Math.abs(middle(s.logo!) - middle(s.actions!)), `logo and links at ${width}px`).toBeLessThan(8);
      expect(s.actions!.x + s.actions!.width, `links inside at ${width}px`).toBeLessThanOrEqual(width);
      expect(Math.abs(middle(s.logo!) - middle(s.bar!)), `logo centred at ${width}px`).toBeLessThanOrEqual(1);
      // The logo fills the bar without making it taller, and stays on one line with the links.
      expect(s.bar!.height, `the bar's height at ${width}px`).toBe(width > 640 ? 60 : 58);
      expect(s.logo!.height, `the logo's height at ${width}px`).toBeGreaterThanOrEqual(width >= 384 ? 44 : 32);
      if (width >= 412) {
        expect(s.mark!.width, `the mark at ${width}px`).toBeCloseTo(44, 1);
        expect(s.wordmark, `the wordmark at ${width}px`).toBeGreaterThan(33.5);
      }
      expect(s.strip!.y, `tabs under the bar at ${width}px`).toBeGreaterThanOrEqual(s.logo!.y + s.logo!.height);
      expect(s.strip!.x + s.strip!.width, `tabs inside at ${width}px`).toBeLessThanOrEqual(width);
      if ([1280, 760, 412, 360].includes(width)) {
        await page.screenshot({ path: `e2e/screenshots/header-${who.name}-${width}.png`, clip: { x: 0, y: 0, width, height: 130 } });
      }
    }
  });
}

for (const who of [{ link: "Register", as: null }, { link: "Unlock and the bell", as: "header-free@example.com" }])
test(`a wide system font keeps ${who.link} beside the logo`, async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "the desktop window is resized");
  await login(page, "/", { as: who.as });
  // The wordmark is in the device's own font: 4.2 to 5.8 em wide in those tried. Wider still here.
  await page.locator("[data-wordmark]").evaluate((el) => { el.style.display = "inline-block"; el.style.width = "5.9em"; });
  for (const width of [320, 340, 360, 375, 384, 393, 400, 401, 412, 416, 430, 431, 480, 481]) {
    await page.setViewportSize({ width, height: 800 });
    const s = await layout(page);
    expect(s.bar!.height, `one line at ${width}px`).toBe(58);
    expect(s.actions!.x, `${who.link} after the logo at ${width}px`).toBeGreaterThan(s.logo!.x + s.logo!.width);
    expect(s.actions!.x + s.actions!.width, `inside at ${width}px`).toBeLessThanOrEqual(width);
  }
});

test("the tabs scroll sideways on a phone and the current one is underlined and in view", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "a phone's width");
  await login(page, "/");
  await page.goto("/past-picks"); // the last tab
  const strip = page.getByTestId("header-tabs");
  const tab = strip.getByRole("link", { name: "Archive" });
  await expect(tab).toHaveAttribute("aria-current", "page");
  await expect(strip.locator("[aria-current=page]")).toHaveCount(1);
  // Today's tab is the first; on a phone the last ones start out of view, so the strip scrolls.
  const s = await layout(page);
  expect(s.stripScrolls).toBe(true);
  expect(s.overflow).toBeLessThanOrEqual(0);
  const [tabBox, stripBox] = await Promise.all([tab.boundingBox(), strip.boundingBox()]);
  expect(tabBox!.x).toBeGreaterThanOrEqual(stripBox!.x);
  expect(tabBox!.x + tabBox!.width).toBeLessThanOrEqual(stripBox!.x + stripBox!.width);
  // The yellow bar under it.
  expect(await tab.evaluate((el) => getComputedStyle(el, "::after").backgroundColor)).toBe("rgb(255, 212, 0)");
  await page.getByRole("banner").screenshot({ path: "e2e/screenshots/header-tabs-last-phone.png" });

  // Scrolled back to the start by hand, Today shows again.
  await strip.evaluate((el) => { el.scrollLeft = 0; });
  await expect(strip.getByRole("link", { name: "Today" })).toBeInViewport();
  await expect(strip).toHaveAttribute("data-fade", "right");
  await page.goto("/");
  await expect(page.getByTestId("header-tabs").getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("banner").screenshot({ path: "e2e/screenshots/header-tabs-today-phone.png" });
});

test("the tabs come in the same order for everyone", async ({ page }, info) => {
  const tabs = page.getByTestId("header-tabs").getByRole("link");
  await login(page, "/");
  await expect(tabs).toHaveText(["Today", "Leaderboard", "Lifestyle", "Market", "Screener", "Watchlist", "Blog", "Archive"]);
  await page.getByRole("banner").screenshot({ path: `e2e/screenshots/header-tabs-order-${info.project.name}.png` });
  await signInAs(page, null);
  await page.goto("/");
  await expect(tabs).toHaveText(["Today", "Leaderboard", "Lifestyle", "Market", "Blog"]);
});

test("the current page's tab is marked; a stock page has none", async ({ page }) => {
  await login(page, "/leaderboard");
  const strip = page.getByTestId("header-tabs");
  await expect(strip.getByRole("link", { name: "Leaderboard" })).toHaveAttribute("aria-current", "page");
  await page.goto("/stock/KO");
  await expect(strip.locator("[aria-current=page]")).toHaveCount(0);
  await page.goto("/past-picks");
  await expect(strip.getByRole("link", { name: "Archive" })).toHaveAttribute("aria-current", "page");
});

test("the menu holds the account links and the theme, and closes", async ({ page }, info) => {
  await login(page, "/market", { as: ADMIN_EMAIL });
  const button = page.getByTestId("menu-button");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("site-menu")).toHaveCount(0);
  await button.click();
  const menu = page.getByTestId("site-menu");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("link", { name: "Account" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Admin" })).toBeVisible();
  await expect(menu.getByRole("group", { name: "Color theme" })).toBeVisible();
  expect(await layout(page).then((s) => s.overflow)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `e2e/screenshots/header-menu-${info.project.name}.png` });

  // Escape closes it and gives the focus back.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  // A click outside closes it.
  await button.click();
  await page.getByRole("main").click({ position: { x: 5, y: 5 } });
  await expect(page.getByTestId("site-menu")).toHaveCount(0);
  // A link closes it and goes there.
  await button.click();
  await page.getByTestId("site-menu").getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByTestId("site-menu")).toHaveCount(0);
});

test("a visitor's menu offers Log in, Register and membership", async ({ page }) => {
  await login(page, "/", { as: null });
  await page.getByTestId("menu-button").click();
  const menu = page.getByTestId("site-menu");
  await expect(menu.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/auth/sign-in");
  await expect(menu.getByRole("link", { name: "Register" })).toHaveAttribute("href", "/auth/sign-up");
  await expect(menu.getByRole("link", { name: "Membership" })).toHaveAttribute("href", "/pricing");
  await expect(menu.getByRole("link", { name: "Account" })).toHaveCount(0);
});

test("members search from the bar; on a phone the magnifier opens it under the bar", async ({ page }, info) => {
  await login(page, "/stock/KO");
  const box = page.getByRole("banner").getByRole("combobox", { name: "Search stocks" });
  const button = page.getByTestId("search-button");
  if (info.project.name === "desktop") {
    await expect(box).toBeVisible();
    await expect(button).toBeHidden();
    return;
  }
  await expect(box).toBeHidden();
  await button.click();
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  const [boxBox, logo] = await Promise.all([box.boundingBox(), page.getByTestId("logo").boundingBox()]);
  expect(boxBox!.y).toBeGreaterThanOrEqual(logo!.y + logo!.height);
  expect(boxBox!.width).toBeGreaterThan(page.viewportSize()!.width - 60);
  await box.fill("berk");
  await expect(page.getByRole("banner").getByRole("option").first()).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/header-search-phone.png" });
  await page.getByRole("banner").getByRole("option").first().click();
  await expect(page).toHaveURL(/\/stock\/BRK\.B$/);
  await expect(box).toBeHidden();
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

test("the wordmark: stockaday. in italic, the a in red and the dot in yellow", async ({ page }) => {
  await login(page, "/");
  const name = page.getByTestId("logo").locator("[data-wordmark]");
  await expect(name).toHaveText("stockaday.");
  await expect(name).toHaveCSS("font-style", "italic");
  const colors = await name.locator("span").evaluateAll((els) => els.map((e) => getComputedStyle(e).color));
  expect(colors).toEqual(["rgb(255, 77, 102)", "rgb(255, 212, 0)"]);
});
