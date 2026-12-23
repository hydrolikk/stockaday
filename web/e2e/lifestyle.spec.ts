import { type Locator, type Page, expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { NO_SECTION_MENU, fakeCovers, login, withLifestyleLock } from "./helpers";

// The Lifestyle page (SPEC §5.10): open without the password, affiliate IDs added at render time
// (AMAZON_ASSOCIATE_TAG=test-20 and BOOKING_AFFILIATE_ID=1234567 in playwright.config.ts).

const itemsOf = (l: Page | Locator) => l.getByTestId("lifestyle-item");
const titles = (l: Locator) => itemsOf(l).getByRole("heading").filter({ visible: true });
/** How many items share the first row. */
const firstRow = async (l: Locator) => {
  const tops = await itemsOf(l).filter({ visible: true }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  return tops.filter((t) => t === tops[0]).length;
};

test.describe("Lifestyle", () => {
  test.setTimeout(90_000); // they take turns (withLifestyleLock)
  test.beforeEach(({ page }) => fakeCovers(page));

  test("anyone can open it, without the password, and sees a few items of each category", async ({ page }, info) => {
    const phone = info.project.name === "phone";
    await withLifestyleLock(async () => {
      const res = await page.goto("/lifestyle");
      expect(res?.status()).toBe(200);
      await expect(page).toHaveURL(/\/lifestyle$/);
      await expect(page.getByRole("heading", { level: 1, name: "Lifestyle" })).toBeVisible();
      await expect(page.getByTestId("affiliate-disclosure")).toContainText("As an Amazon Associate I earn from qualifying purchases.");
      await expect(page.locator("main section h2")).toHaveText(["Books", "Clothing", "Flights"]);

      // One row of five, or two by two on phones. Those Amazon has no picture of come last: one is
      // only found out when its picture arrives (Book Four, Vest Five), and the next one replaces it.
      const books = page.getByTestId("lifestyle-books");
      await expect(titles(books)).toHaveText(["Example Book Two", "Example Book Three With a Much Longer Title",
        "Example Book Five", "Example Book Six", ...(phone ? [] : ["The Intelligent Investor"])]);
      const clothing = page.getByTestId("lifestyle-clothing");
      await expect(titles(clothing)).toHaveText(["Arc'teryx", "Example Vest Six", "Patagonia", "Columbia", ...(phone ? [] : ["The North Face"])]);
      expect([await firstRow(books), await firstRow(clothing)]).toEqual(phone ? [2, 2] : [5, 5]);

      // The picture comes from the link's ASIN, or a plain card with the title stands in for it.
      const image = (l: Locator, t: string) => itemsOf(l).filter({ hasText: t }).getByTestId("item-image");
      await expect(image(books, "Example Book Two")).toHaveAttribute("data-cover", "image");
      await expect(image(books, "Example Book Two").getByRole("img", { name: "Cover of Example Book Two" }))
        .toHaveAttribute("src", "https://m.media-amazon.com/images/P/0000000002.01._SCLZZZZZZZ_SX500_.jpg");
      await expect(image(clothing, "Arc'teryx").getByRole("img", { name: "Photo of Arc'teryx" }))
        .toHaveAttribute("src", "https://m.media-amazon.com/images/P/B00000000V.01._SCLZZZZZZZ_SX500_.jpg");
      await expect(image(clothing, "Patagonia")).toHaveAttribute("data-cover", "fallback");

      const patagonia = itemsOf(clothing).filter({ hasText: "Patagonia" }).getByRole("link");
      await expect(patagonia).toHaveAttribute("href", "https://www.amazon.com/s?k=patagonia+vest&tag=test-20");
      await expect(patagonia).toHaveAttribute("rel", "sponsored noopener");
      await expect(patagonia).toHaveAttribute("target", "_blank");
      await expect(patagonia).toContainText("Shop on Amazon");
      // The buttons of a row line up, whatever the title.
      const bottoms = await itemsOf(books).filter({ visible: true }).getByRole("link")
        .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().bottom)));
      expect(new Set(bottoms).size).toBe(phone ? 2 : 1);

      // Only the destination with a link shows; four or fewer items need no page of their own.
      const flights = page.getByTestId("lifestyle-flights");
      await expect(titles(flights)).toHaveText(["New York"]);
      await expect(flights.getByRole("link")).toHaveAttribute("href", "https://flights.booking.com/?aid=1234567");
      await expect(flights.getByTestId("item-image")).toHaveCount(0);
      await expect(flights.getByTestId("browse")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `e2e/screenshots/lifestyle-${info.project.name}.png`, fullPage: true, animations: "disabled" });

      // The menu jumps to a category and marks it, the last one too, which can't reach the top.
      const menu = page.getByTestId("section-menu");
      for (const name of ["Clothing", "Flights", "Books"]) {
        await menu.getByRole("link", { name }).click();
        await expect(menu.locator("[aria-current]")).toHaveText(name);
        await expect(page.getByRole("heading", { level: 2, name })).toBeInViewport();
      }
      await page.mouse.wheel(0, 20_000);
      await expect(menu.locator("[aria-current]")).toHaveText("Flights");
    });
  });

  test("a category has its own page, with all its items and a menu to the others", async ({ page, context }, info) => {
    await context.route("https://www.amazon.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Shop</title>" }));
    await withLifestyleLock(async () => {
      await page.goto("/lifestyle");
      const browse = page.getByTestId("lifestyle-books").getByTestId("browse");
      await expect(browse).toHaveText("Browse books6 items");
      await browse.click();
      await expect(page).toHaveURL(/\/lifestyle\/books$/);
      await expect(page).toHaveTitle(/^Books · Lifestyle/);
      await expect(page.getByRole("heading", { level: 1, name: "Books" })).toBeVisible();
      await expect(page.getByTestId("affiliate-disclosure")).toBeVisible();
      // The admin's order, with the notes.
      const books = page.getByTestId("lifestyle-books");
      await expect(titles(books)).toHaveText(["The Intelligent Investor", "Example Book Two",
        "Example Book Three With a Much Longer Title", "Example Book Four", "Example Book Five", "Example Book Six"]);
      await expect(books).toContainText("The classic on value investing.");
      await expect(itemsOf(books).filter({ hasText: "Example Book Four" }).getByTestId("item-image")).toHaveAttribute("data-cover", "fallback");
      expect(await firstRow(books)).toBe(info.project.name === "phone" ? 2 : 5);
      await page.screenshot({ path: `e2e/screenshots/lifestyle-books-${info.project.name}.png`, fullPage: true, animations: "disabled" });

      // The picture leads to the shop too, in a new tab.
      const popup = page.waitForEvent("popup");
      const picture = itemsOf(books).filter({ hasText: "Example Book Five" }).getByTestId("item-image");
      await picture.scrollIntoViewIfNeeded();
      const at = (await picture.boundingBox())!;
      await page.mouse.click(at.x + at.width / 2, at.y + 40);
      await expect(await popup).toHaveURL("https://www.amazon.com/gp/product/0000000005?tag=test-20");

      const menu = page.getByTestId("category-menu");
      await expect(menu.getByRole("link")).toHaveText(["All", "Books", "Clothing", "Flights"]);
      await expect(menu.locator("[aria-current=page]")).toHaveText("Books");
      await menu.getByRole("link", { name: "Clothing" }).click();
      await expect(page).toHaveURL(/\/lifestyle\/clothing$/);
      await expect(page.getByRole("heading", { level: 1, name: "Clothing" })).toBeVisible();
      await expect(itemsOf(page.getByTestId("lifestyle-clothing"))).toHaveCount(6);
      await expect(page.getByTestId("category-menu").locator("[aria-current=page]")).toHaveText("Clothing");
      await page.screenshot({ path: `e2e/screenshots/lifestyle-clothing-${info.project.name}.png`, fullPage: true, animations: "disabled" });
      await page.getByTestId("category-menu").getByRole("link", { name: "All" }).click();
      await expect(page).toHaveURL(/\/lifestyle$/);
    });

    // An address without a category says so. The rest of the site still needs the password.
    expect((await page.goto("/lifestyle/nothing"))?.status()).toBe(404);
    await expect(page.getByRole("link", { name: "See everything on Lifestyle" })).toHaveAttribute("href", "/lifestyle");
    for (const path of ["/lifestyle/books/x", "/admin/lifestyle"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("an admin adds, hides and deletes an item", async ({ page }, info) => {
    const title = `E2E book ${info.project.name} ${Date.now()}`;
    page.on("dialog", (d) => d.accept());
    await withLifestyleLock(async () => {
      await login(page, "/admin", { as: ADMIN_EMAIL });
      await page.getByRole("link", { name: "Lifestyle", exact: true }).last().click();
      await expect(page).toHaveURL(/\/admin\/lifestyle$/);
      await expect(page.getByTestId("admin-flights")).toContainText("Tokyo");
      await page.getByTestId("admin-item").filter({ hasText: "Patagonia" }).locator("summary").click();
      await page.addStyleTag({ content: NO_SECTION_MENU });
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
      const card = itemsOf(page).filter({ hasText: title });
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
      await expect(itemsOf(page).filter({ hasText: title })).toHaveCount(0);

      await page.goto("/admin/lifestyle");
      const hidden = page.getByTestId("admin-item").filter({ hasText: title });
      await hidden.locator("summary").click();
      await hidden.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByTestId("flash")).toHaveText("Item deleted.");
      await expect(page.getByTestId("admin-item").filter({ hasText: title })).toHaveCount(0);
    });
  });

  test("an admin adds a category, moves an item into it, renames it and deletes it once empty", async ({ page }, info) => {
    const flash = page.getByTestId("flash");
    page.on("dialog", (d) => d.accept());
    await withLifestyleLock(async (db) => {
      try {
        await login(page, "/admin/lifestyle", { as: ADMIN_EMAIL });
        const form = page.getByTestId("admin-new-category");
        await form.getByLabel("Name", { exact: true }).fill("Books");
        await form.getByRole("button", { name: "Add category" }).click();
        await expect(flash).toHaveText("There is already a category at that address. Choose another name.");
        await form.getByLabel("Name", { exact: true }).fill("Desk & office");
        await form.getByLabel("Introduction", { exact: true }).fill("For the trading desk at home.");
        await form.getByLabel("Button", { exact: true }).fill("See it");
        await form.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `e2e/screenshots/lifestyle-admin-category-${info.project.name}.png` });
        await form.getByRole("button", { name: "Add category" }).click();
        await expect(flash).toContainText("Category added.");
        // Empty, it doesn't show yet.
        await page.goto("/lifestyle");
        await expect(page.locator("main section h2")).toHaveText(["Books", "Clothing", "Flights"]);

        const move = async (to: string) => {
          await page.goto("/admin/lifestyle");
          const item = page.getByTestId("admin-item").filter({ hasText: "Example Vest Six" });
          await item.locator("summary").click();
          await item.getByLabel("Category", { exact: true }).selectOption({ label: to });
          await item.getByRole("button", { name: "Save" }).click();
          await expect(flash).toHaveText("Saved.");
        };
        await move("Desk & office");
        await page.goto("/lifestyle/desk-office");
        await expect(titles(page.getByTestId("lifestyle-desk-office"))).toHaveText(["Example Vest Six"]);
        await expect(page.getByTestId("lifestyle-desk-office").getByRole("link")).toContainText("See it on Amazon");
        await expect(page.getByTestId("category-menu").getByRole("link")).toHaveText(["All", "Books", "Clothing", "Flights", "Desk & office"]);

        // Renamed and moved to the front, it keeps its address. With an item in it, it can't go.
        const edit = page.getByTestId("admin-desk-office").getByTestId("admin-category");
        await page.goto("/admin/lifestyle");
        await edit.locator("summary").click();
        await edit.getByLabel("Name", { exact: true }).fill("Home office");
        await edit.getByLabel("Order", { exact: true }).fill("0");
        await edit.getByRole("button", { name: "Save category" }).click();
        await expect(flash).toHaveText("Category saved.");
        await page.goto("/lifestyle/desk-office");
        await expect(page.getByTestId("category-menu").getByRole("link")).toHaveText(["All", "Home office", "Books", "Clothing", "Flights"]);
        await page.goto("/admin/lifestyle");
        await edit.locator("summary").click();
        await edit.getByRole("button", { name: "Delete" }).click();
        await expect(flash).toHaveText("Move or delete this category’s items first.");

        await move("Clothing");
        await edit.locator("summary").click();
        await edit.getByRole("button", { name: "Delete" }).click();
        await expect(flash).toHaveText("Category deleted.");
        await expect(page.getByTestId("admin-desk-office")).toHaveCount(0);
      } finally {
        await db`UPDATE lifestyle_items SET category = 'clothing' WHERE title = 'Example Vest Six'`;
        await db`DELETE FROM lifestyle_categories WHERE slug = 'desk-office'`;
      }
    });
  });
});
