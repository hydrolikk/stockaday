import { type Locator, type Page, expect, test } from "@playwright/test";
import { NO_SECTION_MENU, login, withDb } from "./helpers";

/** Fails at the first width where a table hides something at its side. */
async function fitAt(page: Page, tables: Locator[], widths: number[]) {
  await page.evaluate(() => document.fonts.ready);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    for (const t of tables) {
      const [hidden, name] = await t.evaluate((el) => [el.scrollWidth - el.clientWidth, el.querySelector("th")!.textContent] as const);
      expect(hidden, `${name} table: hidden at ${width} px`).toBeLessThanOrEqual(0);
    }
  }
}

/** Puts these texts in the net margin row, one per column, the sector's last. */
const showNetMargins = (table: Locator, texts: string[]) => table.evaluate((t, values) => {
  const cells = t.querySelectorAll('[data-testid="ratio-net_margin"] td');
  cells.forEach((c, i) => { (c.querySelector("span:last-child") ?? c).textContent = values[i]; });
}, texts);

// M9: the financial ratios subsection (seeded fake statement items; the card from the real
// analytics job) and /about#ratios.
test.describe("M9: financial ratios", () => {
  test("every column of the ratios fits on a phone, down to small ones", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone layout");
    await login(page, "/stock/KO");
    const table = page.getByTestId("ratios-table");
    await expect(table.locator("thead th")).toHaveText(
      ["Ratio", "Latest Sep 2026", "FY25 Dec 2025", "FY24 Dec 2024", "FY23 Dec 2023", "FY22 Dec 2022", "Sector median"],
      { useInnerText: true });
    // The unit once beside the name, not in every cell; none where the name says it.
    await expect(page.getByTestId("ratio-roe").locator("th")).toHaveText("Return on equity (ROE) %", { useInnerText: true });
    await expect(page.getByTestId("ratio-days_sales").locator("th")).toHaveText("Days sales outstanding", { useInnerText: true });
    await page.getByTestId("ratios-numbers").getByText("Show the numbers").click();
    const numbers = page.getByTestId("ratios-numbers").locator("table").locator("..");
    const fits = (widths: number[]) => fitAt(page, [table, numbers], widths);
    await fits([320, 344, 360, 390, 412, 640, 760, 761, 800, 915]);
    // Losses are longer: common ones in every column, then a few in thousands of percent.
    await showNetMargins(table, Array(6).fill("−88.8"));
    await fits([320, 344, 360, 375, 390, 393, 411, 412, 430]);
    await showNetMargins(table, ["−1717", "−1717", "−1717", "−88.8", "−88.8", "−88.8"]);
    // Not 360: it fits there on phones, but not where the browser rounds characters to whole pixels (CI's).
    await fits([375, 390, 393, 411, 412, 430]);
  });

  test("without enough room the table scrolls, the ratio names and group titles staying put", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone layout");
    await login(page, "/stock/KO");
    await page.setViewportSize({ width: 240, height: 800 });
    const table = page.getByTestId("ratios-table");
    const title = page.getByTestId("ratios-profitability").locator("th").first();
    const name = page.getByTestId("ratio-roe").locator("th").first();
    await expect(title).toHaveText("Profitability");
    const before = [(await title.boundingBox())!.x, (await name.boundingBox())!.x];
    await table.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    expect(await table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect([(await title.boundingBox())!.x, (await name.boundingBox())!.x]).toEqual(before);
  });

  test("KO: five groups, newest column first, statements behind them", async ({ page }, info) => {
    await login(page, "/stock/KO");
    const phone = info.project.name === "phone";
    const shown = { useInnerText: true }; // phones and wide screens show different forms
    const card = page.getByTestId("card-ratios");
    await expect(card.getByRole("heading", { name: "Financial ratios" })).toBeVisible();
    await expect(card.getByRole("link", { name: "How is this calculated?" })).toHaveAttribute("href", "/about#ratios");

    const table = page.getByTestId("ratios-table");
    const heads = table.locator("thead th");
    await expect(heads).toHaveText(phone ? [/^Ratio/, /^Latest\s/, /^FY25/, /^FY24/, /^FY23/, /^FY22/, /^Sector\s+median/] : [
      /^Ratio/, /^Latest \(TTM\)\s+12 months to Sep 2026$/, /^FY2025/, /^FY2024/, /^FY2023/, /^FY2022/,
      /^Sector median/,
    ], shown);
    for (const g of ["profitability", "activity", "financing", "liquidity", "solvency"]) {
      await expect(page.getByTestId(`ratios-${g}`)).toBeVisible();
    }
    // Net income 12.0B on equity 28.0B in FY2025; 12.48B on 29.0B over the latest 12 months.
    const roe = page.getByTestId("ratio-roe").locator("td");
    await expect(roe.nth(0)).toHaveText(phone ? "43.0" : "43.0%", shown);
    await expect(roe.nth(1)).toHaveText(phone ? "42.9" : "42.9%", shown);
    await expect(page.getByTestId("ratio-current_ratio").locator("td").nth(1)).toHaveText(phone ? "1.25" : "1.25×", shown);
    await expect(page.getByTestId("ratio-days_inventory").locator("td").nth(1)).toHaveText(phone ? "91" : "91 days", shown);
    // Price-to-book only for the latest column.
    const pb = page.getByTestId("ratio-price_to_book").locator("td");
    await expect(pb.nth(1)).toHaveText("n/a");
    await expect(pb.nth(1)).toHaveAttribute("title", /latest column only/);
    // Formula on the ratio name; one company in the sector, so no median.
    await expect(page.getByTestId("ratio-roe").getByRole("link")).toHaveAttribute("title", "Net income / Shareholders' equity");
    await expect(page.getByTestId("sector-roe")).toHaveText("n/a");
    await expect(page.getByTestId("sector-roe")).toHaveAttribute("title", /at least 5 are needed/);
    await expect(page.getByTestId("standing-roe")).toHaveAttribute("data-standing", "none");
    await expect(page.getByTestId("ratios-notes")).toContainText("Net income: includes minority interests.");

    // Show the numbers: each value links to its report and names its tag.
    const numbers = page.getByTestId("ratios-numbers");
    await numbers.getByText("Show the numbers").click();
    const revenue = page.getByTestId("item-revenue").locator("td").nth(1);
    await expect(revenue).toHaveText(phone ? "46.0B" : "$46.0B", shown);
    await expect(revenue).toHaveAttribute("title", "us-gaap:Revenues");
    await expect(revenue.getByRole("link")).toHaveAttribute("href", /example-2026-01-27-10q\.htm$/);
    await expect(page.getByTestId("item-gross_profit").locator("td").nth(1))
      .toHaveAttribute("title", /^revenue − cost_of_revenue/);
    await numbers.getByText("Show the numbers").click();

    // DuPont and leverage.
    await expect(page.getByTestId("card-dupont")).toBeVisible();
    await expect(page.getByTestId("dupont-roe")).toContainText("42.9%");
    await expect(page.getByTestId("leverage-chart")).toHaveAttribute("data-bars", "4");
    await expect(page.getByTestId("leverage-sentence")).toHaveText(
      /^In FY2025 the return on equity \(ROE\) was [\d.]+%\. Without debt, we estimate it would have been [\d.]+%: borrowing raised it\.$/);
    await expect(page.getByTestId("leverage-chart")).toContainText("Actual ROE");
    await expect(page.getByTestId("leverage-chart")).toContainText("Estimated ROE without debt");

    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m9-ratios-${info.project.name}.png` });
    const charts = page.getByTestId("card-dupont");
    await charts.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `e2e/screenshots/m9-dupont-leverage-${info.project.name}.png` });
  });

  test("BRK.B: an insurer with several share classes; FRGN: a foreign filer", async ({ page }, info) => {
    await login(page, "/stock/BRK.B");
    // Ratios with no value in any column are left out, and named under the table.
    await expect(page.getByTestId("ratio-current_ratio")).toHaveCount(0);
    await expect(page.getByTestId("ratio-book_value_per_share")).toHaveCount(0);
    await expect(page.getByTestId("ratios-liquidity")).toHaveCount(0);
    await expect(page.getByTestId("ratios-hidden")).toContainText("Not shown, as BRK.B has no value for them:");
    await expect(page.getByTestId("ratios-hidden")).toContainText("Current ratio");
    await expect(page.getByTestId("ratios-hidden")).toContainText("Book value per share");
    await expect(page.getByTestId("ratio-roe").locator("td").first())
      .toHaveText(info.project.name === "phone" ? "13.7" : "13.7%", { useInnerText: true });
    // A dot left of each ratio compares BRK.B with its sector (fake sector figures).
    await expect(page.getByTestId("standing-roe")).toHaveAttribute("data-standing", "good");
    await expect(page.getByTestId("standing-roe")).toHaveAttribute(
      "aria-label", /^Better than most Financials companies: 80th percentile/,
    );
    await expect(page.getByTestId("standing-net_margin")).toHaveAttribute("data-standing", "same");
    await expect(page.getByTestId("standing-debt_ratio")).toHaveAttribute("data-standing", "bad");
    await expect(page.getByTestId("standing-debt_ratio")).toHaveAttribute("aria-label", /lower is better/);
    await expect(page.getByTestId("standing-roa")).toHaveAttribute("data-standing", "none");
    await expect(page.getByTestId("standing-legend")).toContainText("better than most");
    await page.getByTestId("card-ratios").scrollIntoViewIfNeeded();
    await page.getByTestId("card-ratios").screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/m9-brk-b-${info.project.name}.png` });

    await page.goto("/stock/FRGN");
    await expect(page.getByTestId("ratios-na")).toContainText("foreign filers report under IFRS");
  });

  test("DuPont: a value stands across the line from its bar and touches nothing, also with losses", async ({ page }, info) => {
    // Its own stock per project, as the made-up years below replace its real ones for a moment.
    const phone = info.project.name === "phone";
    const ticker = phone ? "BRK.B" : "BRK.A";
    type Year = [margin: number | null, turnover: number | null, leverage: number | null, roe: number | null];
    const cell = (v: number | null) => (v == null ? [null, "nm", "negative_equity"] : [v, "ok", null]);
    const show = (db: Parameters<Parameters<typeof withDb>[0]>[0], years: Year[]) => {
      const rows = years.map((y, i) => [`${2026 - years.length + i}-12-31`, 2026 - years.length + i, ...y.map(cell)]);
      return db`UPDATE analytics_latest SET series = jsonb_set(series, '{ratios,dupont}', ${db.json(rows)})
                WHERE security_id = (SELECT security_id FROM securities WHERE ticker = ${ticker})`;
    };
    /** Per chart: each year's value, whether it is under the line, where its bar goes; and what touches. */
    const read = () => page.getByTestId("card-dupont").evaluate((card) => [...card.querySelectorAll("svg")].map((svg) => {
      const line = svg.querySelector("line")!.getBoundingClientRect().top;
      const box = (el: Element) => el.getBoundingClientRect();
      // The ink of a line of text is a little less tall than its box.
      const texts = [...svg.querySelectorAll("text")].map((t) => {
        const b = box(t);
        return { text: t.textContent!, left: b.left, right: b.right, top: b.top + 3, bottom: b.bottom - 3 };
      });
      const bars = [...svg.querySelectorAll("path")].map((p) => ({ text: "a bar", ...box(p).toJSON() as DOMRect }))
        .filter((b) => b.height > 0);
      const all = [...texts, ...bars];
      const edge = box(svg);
      return {
        values: [...svg.querySelectorAll("g")].map((g) => {
          const value = box(g.querySelector("text")!);
          const bar = g.querySelector("path");
          return [g.querySelector("text")!.textContent, (value.top + value.bottom) / 2 > line ? "under" : "above",
            !bar || box(bar).height === 0 ? "none" : box(bar).bottom > line + 1 ? "down" : "up"];
        }),
        yearsLowest: [...svg.querySelectorAll("g")].every((g) =>
          [...g.children].every((c) => c === g.lastElementChild || box(c).bottom < box(g.lastElementChild!).bottom)),
        touching: all.flatMap((a, i) => all.slice(i + 1).flatMap((b) =>
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom ? [`${a.text} and ${b.text}`] : [])),
        outside: texts.filter((t) => t.left < edge.left - 1 || t.right > edge.right + 1 || t.top < edge.top - 1).map((t) => t.text),
      };
    }));
    const clean = async (what: string) => {
      for (const width of phone ? [412, 344, 360] : [800, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(async () => (await read()).map((c) => [c.touching, c.outside, c.yearsLowest]), `${what} at ${width} px`)
          .toEqual(Array(4).fill([[], [], true]));
      }
    };
    await withDb(async (db) => {
      const [before] = await db<{ dupont: Year[] }[]>`
        SELECT series->'ratios'->'dupont' AS dupont FROM analytics_latest
        WHERE security_id = (SELECT security_id FROM securities WHERE ticker = ${ticker})`;
      try {
        // Two loss years: the margin and the return go down from the line, their values above it.
        await show(db, [[-0.618, 0.29, 1.18, -0.212], [-0.6, 0.45, 1.26, -0.344]]);
        await login(page, `/stock/${ticker}`);
        await page.evaluate(() => document.fonts.ready);
        await page.getByTestId("card-dupont").scrollIntoViewIfNeeded();
        await clean("two loss years");
        const [margin, turnover, , roe] = await read();
        expect(margin.values).toEqual([["−61.8%", "above", "down"], ["−60.0%", "above", "down"]]);
        expect(turnover.values).toEqual([["0.29×", "under", "up"], ["0.45×", "under", "up"]]);
        expect(roe.values).toEqual([["−21.2%", "above", "down"], ["−34.4%", "above", "down"]]);
        await page.getByTestId("card-dupont").screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/dupont-losses-${info.project.name}.png` });

        // Four years, losses then a profit, very large values, and a year without a return on equity.
        await show(db, [[-12.348, 0.03, 1.45, -0.412], [-14.872, 0.02, 3615.03, null], [-3.151, 0.21, 2.4, -1.153], [0.124, 0.35, 2.2, 0.082]]);
        await page.reload();
        await page.getByTestId("card-dupont").scrollIntoViewIfNeeded();
        await clean("four years, large values");
        await page.setViewportSize({ width: phone ? 360 : 1280, height: 900 });
        const title = page.getByTestId("dupont-margin").locator("figcaption");
        await expect(title).toHaveText(phone ? "Net margin\u00a0%" : "Net margin");
        const charts = await read();
        expect(charts[0].values).toEqual(phone
          ? [["−1235", "above", "down"], ["−1487", "above", "down"], ["−315", "above", "down"], ["12.4", "under", expect.any(String)]]
          : [["−1234.8%", "above", "down"], ["−1487.2%", "above", "down"], ["−315.1%", "above", "down"], ["12.4%", "under", expect.any(String)]]);
        expect(charts[3].values[1]).toEqual(["n/a", "under", "none"]);
        // Screen readers get the values in full.
        await expect(page.getByTestId("dupont-margin").getByRole("img")).toHaveAttribute("aria-label",
          "Net margin: FY2022 −1234.8%, FY2023 −1487.2%, FY2024 −315.1%, FY2025 12.4%");
        await page.getByTestId("card-dupont").screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/dupont-large-${info.project.name}.png` });
      } finally {
        await db`UPDATE analytics_latest SET series = jsonb_set(series, '{ratios,dupont}', ${db.json(before.dupont)})
                 WHERE security_id = (SELECT security_id FROM securities WHERE ticker = ${ticker})`;
      }
    });
  });

  test("the methodology page explains the ratios", async ({ page }, info) => {
    await login(page, "/about");
    const about = page.getByTestId("about-ratios");
    await expect(about).toBeVisible();
    await expect(about).toContainText("Return on equity (ROE)");
    await expect(about).toContainText("estimated ROE without debt");
    await about.screenshot({ path: `e2e/screenshots/m9-about-ratios-${info.project.name}.png` });
  });
});
