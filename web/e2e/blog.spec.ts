import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL } from "./env";
import { login, signInAs } from "./helpers";

// M14: the weekly blog (SPEC §5.7). Seeded articles; each project writes its own new one.
const PUBLISHED = "/blog/staples-steady-as-banks-wobble-2026-12-04";

test.describe("M14: blog", () => {
  test("free visitors read published articles, never drafts", async ({ page }, info) => {
    await login(page, "/", { as: null });
    await page.getByRole("banner").getByRole("link", { name: "Blog" }).click();
    await expect(page.getByRole("heading", { name: "The week in stocks" })).toBeVisible();
    const list = page.getByTestId("blog-list");
    await expect(list).toContainText("Staples steady as banks wobble");
    await expect(list).not.toContainText("Miners slide as oil firms");
    await page.screenshot({ path: `e2e/screenshots/m14-blog-${info.project.name}.png`, fullPage: true });

    await list.getByRole("link", { name: "Staples steady as banks wobble" }).click();
    await expect(page).toHaveURL(PUBLISHED);
    const article = page.getByTestId("article");
    await expect(article.getByRole("heading", { level: 1 })).toHaveText("Staples steady as banks wobble");
    await expect(article.getByRole("heading", { name: "Sectors" })).toBeVisible();
    await expect(article.locator("strong")).toHaveText("2.1%");
    await expect(article.getByRole("link", { name: "The Coca-Cola Company" })).toHaveAttribute("href", "/stock/KO");
    await expect(article).toContainText("Drafted with AI from this site’s data and web research");
    await expect(article).toContainText("6 Dec 2026");
    const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(ld).toMatchObject({ "@type": "Article", headline: "Staples steady as banks wobble" });
    await page.screenshot({ path: `e2e/screenshots/m14-article-${info.project.name}.png`, fullPage: true });

    expect((await page.goto("/blog/miners-slide-as-oil-firms-2026-12-11"))?.status()).toBe(404);
    expect((await page.goto("/admin/articles"))?.status()).toBe(404);
  });

  test("an admin reviews the weekly draft", async ({ page }, info) => {
    await login(page, "/admin", { as: ADMIN_EMAIL });
    await page.getByRole("link", { name: /^Articles/ }).click();
    const rows = page.getByTestId("articles");
    await expect(rows.locator('tr[data-slug="miners-slide-as-oil-firms-2026-12-11"]')).toContainText("Draft");
    await rows.getByRole("link", { name: "Miners slide as oil firms" }).click();
    await expect(page.getByTestId("article-status")).toContainText("Draft: only admins can see it");
    await expect(page.getByTestId("article-status")).toContainText("covers the week to 11 Dec 2026");
    await expect(page.getByLabel("Article")).toHaveValue(/Draft opening paragraph/);
    await expect(page.getByTestId("article-preview").getByRole("link", { name: "Berkshire Hathaway" })).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/m14-editor-${info.project.name}.png`, fullPage: true });
  });

  test("an admin writes, publishes, unpublishes and deletes an article", async ({ page }, info) => {
    const title = `Test article ${info.project.name} ${Date.now()}`;
    await login(page, "/admin/articles", { as: ADMIN_EMAIL });
    await page.getByRole("button", { name: "New article" }).click();
    await expect(page.getByTestId("flash")).toHaveText("New draft created.");

    // A bad address is refused and nothing else changes.
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Address").fill("Not A Slug!");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByTestId("flash")).toContainText("lowercase letters");

    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Address").fill("");
    await page.getByLabel("Summary").fill("A short test.");
    await page.getByLabel("Article").fill(
      "Opening paragraph about the week.\n\n## Picks\n- [Coca-Cola](/stock/KO) moved\n- <b>no html</b>",
    );
    await page.getByRole("button", { name: "Save and publish" }).click();
    await expect(page.getByTestId("flash")).toHaveText("Published: the article is live.");
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    await expect(page.getByRole("link", { name: "View on the site →" })).toHaveAttribute("href", `/blog/${slug}`);

    // Anyone can read it now.
    await signInAs(page, null);
    await page.goto(`/blog/${slug}`);
    const article = page.getByTestId("article");
    await expect(article.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(article.getByRole("listitem").nth(1)).toHaveText("<b>no html</b>");
    await expect(article).not.toContainText("Drafted with AI"); // written by hand
    await page.goto("/blog");
    await expect(page.getByTestId("blog-list")).toContainText(title);

    // Unpublish, then delete.
    await signInAs(page, ADMIN_EMAIL);
    await page.goto("/admin/articles");
    await page.getByTestId("articles").getByRole("link", { name: title }).click();
    await page.getByRole("button", { name: "Unpublish" }).click();
    await expect(page.getByTestId("flash")).toHaveText("Unpublished: back to draft.");
    expect((await page.request.get(`/blog/${slug}`)).status()).toBe(404);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByTestId("flash")).toHaveText("Article deleted.");
    await expect(page.getByTestId("articles")).not.toContainText(title);
  });
});
