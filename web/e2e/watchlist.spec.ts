import { type Route, expect, test } from "@playwright/test";
import { login, withDb } from "./helpers";

// The watchlist and its comparator (SPEC §5.12), members only. The two projects run at the same
// time on one database, so each uses its own member: desktop the seeded member, phone the payer.

const who = (project: string) => (project === "phone" ? "payer@example.com" : "member@example.com");

async function setList(email: string, rows: [number, boolean][]) {
  await withDb(async (db) => {
    await db`DELETE FROM watchlist WHERE user_id = ${`fake:${email}`}`;
    for (const [id, compared] of rows) {
      await db`INSERT INTO watchlist (user_id, security_id, compared, added_at)
               VALUES (${`fake:${email}`}, ${id}, ${compared}, now() + ${`${id} seconds`}::interval)`;
    }
  });
}

test.describe("watchlist", () => {
  test.describe.configure({ mode: "serial" }); // the tests of one project share its member's list

  test("add from search, compare up to 5, take out and remove", async ({ page }, info) => {
    const email = who(info.project.name);
    await setList(email, []);
    await login(page, "/watchlist", { as: email });
    await expect(page.getByTestId("comparator")).toContainText("Add stocks to your watchlist below");

    const search = page.getByRole("combobox", { name: "Add a stock to your watchlist" });
    await search.fill("KO");
    await page.getByTestId("search-option").filter({ hasText: /^KO/ }).first().click();
    await expect(page.getByTestId("watch-reply")).toHaveText("Added KO.");
    await expect(page.getByTestId("watch-row")).toHaveCount(1);
    await expect(page.getByTestId("compare-col")).toHaveCount(1); // a new stock joins the comparator
    await expect(page).toHaveURL(/\/watchlist$/); // choosing adds, it does not open the stock

    // Five compared and one more watched: the sixth can't be ticked.
    await setList(email, [[1, true], [2, true], [3, true], [4, true], [5, true], [7, false]]);
    await page.reload();
    await expect(page.getByTestId("compare-col")).toHaveCount(5);
    await expect(page.getByTestId("comparator")).toContainText("5 of 5");
    await expect(page.getByLabel("Compare KOF")).toBeDisabled();
    await expect(page.getByTestId("compare-row-close").locator("td")).toHaveCount(5);
    await expect(page.getByTestId("compare-row-close").locator("td").first()).toHaveText(/^\$\d/);
    await page.screenshot({ path: `e2e/screenshots/watchlist-${info.project.name}.png`, fullPage: true });

    await page.getByRole("button", { name: "Take META out of the comparator" }).click();
    await expect(page.getByTestId("compare-col")).toHaveCount(4);
    await expect(page.getByLabel("Compare META")).not.toBeChecked();
    await page.getByLabel("Compare KOF").check();
    await expect(page.getByTestId("compare-col")).toHaveCount(5);
    await expect(page.getByTestId("compare-col").last()).toContainText("KOF");

    await page.getByRole("button", { name: "Remove OLDCO from your watchlist" }).click();
    await expect(page.locator('[data-testid="watch-row"][data-ticker="OLDCO"]')).toHaveCount(0);
    await expect(page.getByTestId("compare-col")).toHaveCount(4);
  });

  test("the section titles and row labels stay in view while the columns scroll", async ({ page }, info) => {
    const email = who(info.project.name);
    await setList(email, [[1, true], [2, true], [3, true], [4, true], [5, true]]);
    await login(page, "/watchlist", { as: email });
    const scroll = page.getByTestId("compare-scroll");
    // Only the comparator scrolls sideways, never the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await scroll.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    const box = (await scroll.boundingBox())!;
    for (const label of await page.getByTestId("compare-section").all()) {
      expect((await label.boundingBox())!.x).toBeGreaterThanOrEqual(box.x);
    }
    expect((await page.locator("th[scope=row]").first().boundingBox())!.x).toBeGreaterThanOrEqual(box.x - 1);
    await page.getByTestId("comparator").screenshot({ path: `e2e/screenshots/compare-scrolled-${info.project.name}.png` });
  });

  test("the button on a stock page adds and removes it", async ({ page }, info) => {
    const email = who(info.project.name);
    await setList(email, []);
    await login(page, "/stock/BRK.A", { as: email });
    const button = page.getByTestId("watch-button");
    await expect(button).toHaveText("Add to watchlist");
    await button.click();
    await expect(button).toHaveText("On your watchlist");
    await expect(page.getByText("Added BRK.A.")).toBeVisible(); // saved: the button itself doesn't wait
    await page.reload();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.locator('section[aria-labelledby="stock-title"]')
      .screenshot({ path: `e2e/screenshots/watch-button-${info.project.name}.png` });
    await page.getByTestId("watchlist-link").click();
    await page.waitForURL("**/watchlist");
    await expect(page.locator('[data-testid="watch-row"][data-ticker="BRK.A"]')).toHaveCount(1);
    await page.goto("/stock/BRK.A");
    await page.getByTestId("watch-button").click();
    await expect(page.getByTestId("watch-button")).toHaveText("Add to watchlist");
  });

  test("the star fills at once, and empties again when saving fails", async ({ page }) => {
    const email = who(test.info().project.name);
    await setList(email, []);
    await login(page, "/stock/BRK.A", { as: email });
    const button = page.getByTestId("watch-button");
    const fill = () => button.locator("svg").evaluate((el) => getComputedStyle(el).fill);
    expect(await fill()).toBe("rgba(0, 0, 0, 0)");

    // Hold the save back: the star doesn't wait for it.
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const save = async (route: Route) => {
      if (route.request().method() === "POST") await gate;
      await route.continue();
    };
    await page.route("**/stock/BRK.A", save);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveText("On your watchlist");
    await expect.poll(fill).toBe("rgb(255, 212, 0)");
    await withDb(async (db) => {
      expect(await db`SELECT 1 FROM watchlist WHERE user_id = ${`fake:${email}`}`).toHaveLength(0);
    });
    release();
    await expect(page.getByText("Added BRK.A.")).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.unroute("**/stock/BRK.A", save);

    // The connection drops: the star goes back to what is stored, with a message, not an error page.
    await page.route("**/stock/BRK.A", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await button.click();
    await expect(page.getByText("That didn’t save. Try again.")).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect.poll(fill).toBe("rgb(255, 212, 0)");
  });

  test("the homepage's star stays on once saved", async ({ page }) => {
    const email = who(test.info().project.name);
    await setList(email, []);
    await login(page, "/", { as: email });
    const button = page.getByTestId("watch-button");
    await button.click();
    await expect(page.getByText(/^Added /)).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await setList(email, []);
  });

  test("free accounts see the paywall; visitors are sent to log in", async ({ page }) => {
    await login(page, "/watchlist", { as: "bull@example.com" });
    await expect(page.getByTestId("paywall")).toContainText("Watchlist");
    await expect(page.getByTestId("watchlist-link")).toHaveCount(0);
    await page.goto("/stock/KO"); // today's free stock or the paywall: never the button
    await expect(page.getByTestId("watch-button")).toHaveCount(0);

    await page.request.post("/api/test/sign-out");
    await page.goto("/watchlist");
    await page.waitForURL(/\/auth\/sign-in\?next=%2Fwatchlist|\/auth\/sign-in\?next=\/watchlist/);
  });
});
