import { expect, test } from "@playwright/test";
import { NO_SECTION_MENU, login } from "./helpers";

// Insider trades (SPEC §6.8): outside the members-only section, so visitors see it on the
// pick. KO's Form 4 rows and names are fake (seed.sql).
test.describe("insider trades", () => {
  test("KO shows its purchases and sales of the last 12 months", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const section = page.getByTestId("insiders");
    await expect(section.getByRole("heading", { name: "Insider trades" })).toBeVisible();
    await expect(page.getByTestId("insiders-sentence")).toHaveText(
      "In the last 12 months, 2 insiders bought $1.5M of shares; 3 insiders sold $15.0M "
      + "($5.0M under pre-arranged plans; $9.3M right after exercising options).",
    );
    const rows = page.getByTestId("insider-row");
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toContainText("Example Jane Q");
    await expect(rows.first()).toContainText("Director");
    await expect(rows.first()).toContainText("Bought");
    await expect(rows.nth(1)).toContainText("Planned");
    await expect(rows.nth(2)).toContainText("After option exercise");
    await expect(page.locator('[data-testid="insider-row"][data-code="P"]')).toHaveCount(2);
    await expect(rows.first().getByRole("link", { name: /Form 4/ })).toHaveAttribute(
      "href",
      "https://www.sec.gov/Archives/edgar/data/21344/000002134426800001/0000021344-26-800001-index.htm",
    );
    await expect(section.getByRole("link", { name: "How is this compiled?" }))
      .toHaveAttribute("href", "/about#insiders");
    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/insiders-${info.project.name}.png` });
  });

  test("a company with no reported trades says so; a foreign filer explains why", async ({ page }) => {
    await login(page, "/stock/BRK.B");
    await expect(page.getByTestId("insiders-sentence")).toHaveText(
      "No open-market purchases or sales by insiders were reported in the last 12 months.",
    );
    await expect(page.getByTestId("insider-row")).toHaveCount(0);
    await page.goto("/stock/FRGN");
    await expect(page.getByTestId("insiders-none")).toContainText("foreign issuer");
  });

  test("the about page explains it", async ({ page }) => {
    await login(page, "/about", { as: null });
    await expect(page.getByText(/must report each\s+trade in its shares to the SEC on Form 4/)).toBeVisible();
  });
});
