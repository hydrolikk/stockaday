import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login } from "./helpers";

// The header narrows without wrapping into a mess (SPEC §5.6): first the theme label goes,
// then the Leaderboard link becomes a trophy (with Past picks and Watchlist as icons), then the
// "Stock A Day" name goes, and only then does the search take its own row, as on phones.

async function state(page: Page) {
  // The header refits in a ResizeObserver callback, before the next paint: measure after it.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.getByTestId("header-row").evaluate((row) => {
    const box = (el: Element | null) => el?.getBoundingClientRect() ?? null;
    const label = row.querySelector("[data-theme-label]");
    const name = row.querySelector("[data-testid=logo] span span");
    const visible = (el: Element | null) => !!el && getComputedStyle(el).display !== "none";
    const board = row.querySelector("[data-testid=leaderboard-link]");
    return {
      hide: row.getAttribute("data-hide") ?? "",
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      rowOverflow: row.scrollWidth - row.clientWidth,
      label: visible(label), name: visible(name),
      boardText: visible(board?.querySelector("span") ?? null), boardIcon: visible(board?.querySelector("svg") ?? null),
      logo: box(row.querySelector("[data-testid=logo]")), nav: box(row.querySelector("nav")),
      search: box(row.querySelector("[role=combobox]")),
    };
  });
}

const middle = (b: { y: number; height: number }) => b.y + b.height / 2;

for (const who of [
  { name: "admin", as: ADMIN_EMAIL }, { name: "member", as: undefined }, { name: "visitor", as: null },
]) {
  test(`the ${who.name} header narrows step by step down to 650 px`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the desktop window is resized; phones have their own test");
    await login(page, "/", who.as === undefined ? {} : { as: who.as });
    const seen: string[] = [];
    for (let width = 1280; width >= 650; width -= 30) {
      await page.setViewportSize({ width, height: 800 });
      const s = await state(page);
      if (!seen.includes(s.hide)) seen.push(s.hide);
      expect(s.overflow, `page overflow at ${width}px`).toBeLessThanOrEqual(0);
      expect(s.label, `label at ${width}px`).toBe(!s.hide.includes("label"));
      expect(s.name, `name at ${width}px`).toBe(!s.hide.includes("name"));
      // The Leaderboard link: its word, or the trophy, never both.
      expect(s.boardText, `leaderboard word at ${width}px`).toBe(!s.hide.includes("board"));
      expect(s.boardIcon, `trophy at ${width}px`).toBe(s.hide.includes("board"));
      // The logo and the links always share a line.
      expect(Math.abs(middle(s.logo!) - middle(s.nav!)), `logo and links at ${width}px`).toBeLessThan(8);
      if (s.search) {
        if (s.hide.includes("stack")) {
          expect(s.search.y, `search below at ${width}px`).toBeGreaterThan(s.nav!.y + s.nav!.height - 1);
        } else {
          expect(s.rowOverflow, `row overflow at ${width}px`).toBeLessThanOrEqual(1);
          expect(Math.abs(middle(s.search) - middle(s.nav!)), `search on the row at ${width}px`).toBeLessThan(8);
        }
      }
      if ([1280, 1010, 860, 740, 680].includes(width)) {
        await page.screenshot({ path: `e2e/screenshots/header-${who.name}-${width}.png`, clip: { x: 0, y: 0, width, height: 140 } });
      }
    }
    // Steps only ever add up, in order.
    const order = ["", "label", "label board", "label board name", "label board name stack"];
    expect(seen.map((h) => order.indexOf(h))).toEqual([...seen.map((h) => order.indexOf(h))].sort());
    expect(seen[0]).toBe("");
  });
}
