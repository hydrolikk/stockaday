import { type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { fakeCovers, login } from "./helpers";

// The Lifestyle page (SPEC §5.10): open without the password, affiliate IDs added at render time
// (AMAZON_ASSOCIATE_TAG=test-20 and BOOKING_AFFILIATE_ID=1234567 in playwright.config.ts).

/** Waits until no item added by the admin test (of either project) is on the page. */
async function withoutTestItems(page: Page) {
  await expect.poll(async () => {
    await page.reload();
    return page.getByTestId("lifestyle-item").filter({ hasText: "E2E book" }).count();
  }).toBe(0);
}

test.describe("Lifestyle", () => {
  test.beforeEach(({ page }) => fakeCovers(page));

  test("anyone can open it, without the password", async ({ page }, info) => {
    const res = await page.goto("/lifestyle");
    expect(res?.status()).toBe(200);
    await expect(page).toHaveURL(/\/lifestyle$/);
    await withoutTestItems(page);
    await expect(page.getByRole("heading", { level: 1, name: "Lifestyle" })).toBeVisible();
    await expect(page.getByTestId("affiliate-disclosure")).toContainText("As an Amazon Associate I earn from qualifying purchases.");

    const vests = page.getByTestId("lifestyle-vests");
    await expect(vests.getByTestId("lifestyle-item")).toHaveCount(4);
    // Vests: the product photo from the link's ASIN, or a plain card for a search link.
    const photo = (t: string) => vests.getByTestId("lifestyle-item").filter({ hasText: t }).getByTestId("item-image");
    await expect(photo("Arc'teryx")).toHaveAttribute("data-cover", "image");
    await expect(photo("Arc'teryx").getByRole("img", { name: "Photo of Arc'teryx" }))
      .toHaveAttribute("src", "https://m.media-amazon.com/images/P/B00000000V.01._SCLZZZZZZZ_SX500_.jpg");
    await expect(photo("Patagonia")).toHaveAttribute("data-cover", "fallback");
    const vestTops = await vests.getByTestId("lifestyle-item").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(vestTops.filter((t) => t === vestTops[0]).length).toBe(info.project.name === "phone" ? 1 : 4);
    const patagonia = vests.getByTestId("lifestyle-item").filter({ hasText: "Patagonia" }).getByRole("link");
    await expect(patagonia).toHaveAttribute("href", "https://www.amazon.com/s?k=patagonia+vest&tag=test-20");
    await expect(patagonia).toHaveAttribute("rel", "sponsored noopener");
    await expect(patagonia).toHaveAttribute("target", "_blank");
    await expect(patagonia).toContainText("Shop on amazon.com");

    // Books: the cover from the link's ASIN, or a plain one with the title.
    const books = page.getByTestId("lifestyle-books");
    await expect(books).toContainText("The Intelligent Investor");
    const cover = (t: string) => books.getByTestId("lifestyle-item").filter({ hasText: t }).getByTestId("item-image");
    await expect(cover("The Intelligent Investor")).toHaveAttribute("data-cover", "fallback");
    await expect(cover("Example Book Four")).toHaveAttribute("data-cover", "fallback");
    await expect(cover("Example Book Two")).toHaveAttribute("data-cover", "image");
    await expect(cover("Example Book Two").getByRole("img", { name: "Cover of Example Book Two" }))
      .toHaveAttribute("src", "https://m.media-amazon.com/images/P/0000000002.01._SCLZZZZZZZ_SX500_.jpg");
    await expect(cover("Example Book Five").getByRole("img")).toHaveAttribute("src", /\/P\/0000000005\./);
    // Five a row on desktop, one on phones.
    const tops = await books.getByTestId("lifestyle-item").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    const firstRow = tops.filter((t) => t === tops[0]).length;
    expect(firstRow).toBe(info.project.name === "phone" ? 1 : 5);
    // On phones each product sits in the middle of the page, its button as wide as its cover.
    if (info.project.name === "phone") {
      const off = await page.locator('[data-testid="item-image"], [data-testid="item-image"] ~ *').evaluateAll((els) => els.map((e) => {
        const r = e.getBoundingClientRect();
        return Math.abs(r.left + r.right - document.documentElement.clientWidth) / 2;
      }));
      expect(off.length).toBeGreaterThan(20);
      expect(Math.max(...off)).toBeLessThanOrEqual(1);
      const widths = await books.locator('[data-testid="item-image"], a').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
      expect(new Set(widths)).toEqual(new Set([240]));
    }
    // The buttons line up at the bottom of each card, whatever the title or note.
    const gaps = await books.getByTestId("lifestyle-item").evaluateAll((els) => els.map((e) => {
      const b = e.querySelector("a")!.getBoundingClientRect();
      return Math.round(e.getBoundingClientRect().bottom - b.bottom);
    }));
    expect(new Set(gaps).size).toBe(1);
    // Only the destination with a link shows; the others wait for theirs.
    const flights = page.getByTestId("lifestyle-flights").getByTestId("lifestyle-item");
    await expect(flights).toHaveCount(1);
    await expect(flights.getByRole("link")).toHaveAttribute("href", "https://flights.booking.com/?aid=1234567");
    await expect(page.getByTestId("lifestyle-flights")).not.toContainText("Tokyo");
    await page.screenshot({ path: `e2e/screenshots/lifestyle-${info.project.name}.png`, fullPage: true });
    await books.scrollIntoViewIfNeeded();
    await books.screenshot({ path: `e2e/screenshots/lifestyle-books-${info.project.name}.png` });
    await vests.scrollIntoViewIfNeeded();
    await vests.screenshot({ path: `e2e/screenshots/lifestyle-vests-${info.project.name}.png` });

    // The rest of the site still needs the password, and the admin page is not there.
    await page.goto("/lifestyle/x");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/admin/lifestyle");
    await expect(page).toHaveURL(/\/login/);
  });

  test("an admin adds, hides and deletes an item", async ({ page }, info) => {
    const title = `E2E book ${info.project.name} ${Date.now()}`;
    page.on("dialog", (d) => d.accept());
    await login(page, "/admin", { as: ADMIN_EMAIL });
    await page.getByRole("link", { name: "Lifestyle", exact: true }).last().click();
    await expect(page).toHaveURL(/\/admin\/lifestyle$/);
    await expect(page.getByTestId("admin-flights")).toContainText("Tokyo");
    await expect.poll(async () => {
      await page.reload();
      return page.getByTestId("admin-item").filter({ hasText: "E2E book" }).count();
    }).toBe(0);
    await page.getByTestId("admin-item").filter({ hasText: "Patagonia" }).locator("summary").click();
    await page.screenshot({ path: `e2e/screenshots/lifestyle-admin-${info.project.name}.png`, fullPage: true });

    const books = page.getByTestId("admin-books");
    const add = books.getByTestId("admin-add");
    await add.locator("summary").click();
    await add.getByLabel("Title", { exact: true }).fill(title);
    await add.getByLabel("Subtitle", { exact: true }).fill("Some Author");
    await add.getByLabel("Link", { exact: true }).fill("http://www.amazon.com/dp/B0000");
    await add.getByRole("button", { name: "Add" }).click();
    await expect(page.getByTestId("flash")).toHaveText("The link must be a full https:// address, or empty.");

    await add.locator("summary").click();
    await add.getByLabel("Title", { exact: true }).fill(title);
    await add.getByLabel("Subtitle", { exact: true }).fill("Some Author");
    await add.getByLabel("Link", { exact: true }).fill("https://www.amazon.com/dp/B0000");
    await add.getByLabel("Cover image", { exact: true }).fill("https://m.media-amazon.com/images/I/e2e-cover.jpg");
    await add.getByRole("button", { name: "Add" }).click();
    await expect(page.getByTestId("flash")).toHaveText("Item added.");

    await page.goto("/lifestyle");
    const card = page.getByTestId("lifestyle-item").filter({ hasText: title });
    await expect(card).toContainText("Some Author");
    await expect(card.getByRole("link")).toHaveAttribute("href", "https://www.amazon.com/dp/B0000?tag=test-20");
    await expect(card.getByRole("img")).toHaveAttribute("src", "https://m.media-amazon.com/images/I/e2e-cover.jpg");

    await page.goto("/admin/lifestyle");
    const item = page.getByTestId("admin-item").filter({ hasText: title });
    await item.locator("summary").click();
    await item.getByLabel("Shown on the page").uncheck();
    await item.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("flash")).toHaveText("Saved.");
    await expect(page.getByTestId("admin-item").filter({ hasText: title })).toContainText("Hidden");
    await page.goto("/lifestyle");
    await expect(page.getByTestId("lifestyle-item").filter({ hasText: title })).toHaveCount(0);

    await page.goto("/admin/lifestyle");
    const hidden = page.getByTestId("admin-item").filter({ hasText: title });
    await hidden.locator("summary").click();
    await hidden.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByTestId("flash")).toHaveText("Item deleted.");
    await expect(page.getByTestId("admin-item").filter({ hasText: title })).toHaveCount(0);
  });
});
