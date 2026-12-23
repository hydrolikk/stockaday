import { expect, test } from "@playwright/test";
import { MEMBER_EMAIL, SITE_PASSWORD } from "./env";
import { NO_SECTION_MENU, dots, login, openDot, selectRange, signInAs } from "./helpers";

test.describe("password gate", () => {
  for (const p of ["/", "/stock/KO", "/stock/NOPE", "/anything"]) {
    test(`${p} redirects to /login without the cookie`, async ({ page }) => {
      const res = await page.request.get(p, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      const location = new URL(res.headers().location!, "http://x");
      expect(location.pathname).toBe("/login");
      expect(location.searchParams.get("next")).toBe(p === "/" ? null : p);
    });
  }

  test("Vercel's own paths are not behind the password", async ({ page }) => {
    // The older addresses of Web Analytics (today's: visit-counter.spec.ts); locally, 404.
    const res = await page.request.get("/_vercel/insights/script.js", { maxRedirects: 0 });
    expect(res.status()).not.toBe(307);
  });

  test("a forged cookie is rejected", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "sotd_session", value: "9999999999999.forged", url: baseURL! }]);
    await page.goto("/stock/KO");
    await expect(page).toHaveURL(/\/login/);
  });

  test("wrong password shows an error, right one lands on the page", async ({ page }) => {
    await signInAs(page, MEMBER_EMAIL); // KO is for members (SPEC §5.6)
    await page.goto("/login?next=/stock/KO");
    await page.getByLabel("Password").fill("wrong");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.locator("#login-error")).toHaveText("Wrong password.");
    await page.getByLabel("Password").fill(SITE_PASSWORD);
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page).toHaveURL(/\/stock\/KO$/);
    await expect(page.getByTestId("last-close")).toBeVisible();
    const cookie = (await page.context().cookies()).find((c) => c.name === "sotd_session");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("Lax");
  });

  test("the login page is never indexed", async ({ page }) => {
    const res = await page.request.get("/login");
    expect(res.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(await (await page.request.get("/robots.txt")).text()).toContain("Disallow: /");
  });
});

test.describe("KO page", () => {
  test.beforeEach(async ({ page }) => login(page));

  test("header and key stats", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The Coca-Cola Company");
    await expect(page.getByTestId("last-close")).toHaveText("$94.18");
    // No date under the price: it reads as a mismatch with the day of the pick. The chart has it.
    await expect(page.getByText(/^Close of/)).toHaveCount(0);
    await expect(page.getByText("−1.05%").first()).toBeVisible();
    await expect(page.getByTestId("stat-volume")).toHaveText("15.1M");
    await expect(page.getByTestId("stat-52w-high")).toHaveText("$120.50");
    await expect(page.getByTestId("stat-52w-low")).toHaveText("$40.25");
    await expect(page.getByText("Consumer Staples").first()).toBeVisible();
  });

  test("all seven ranges", async ({ page }) => {
    const chart = page.getByTestId("price-chart");
    await expect(chart).toHaveAttribute("data-range", "1Y");
    const expected: Record<string, [string, number, number]> = {
      // label: granularity, min points, max points
      "1M": ["daily", 20, 24], "3M": ["daily", 62, 67], "6M": ["daily", 125, 132],
      YTD: ["daily", 235, 252], "1Y": ["daily", 250, 263], "5Y": ["daily", 1250, 1310],
      Max: ["weekly", 3385, 3392], // 3,123 stored weeks + ~265 rolled up from daily,
    };
    for (const [label, [granularity, min, max]] of Object.entries(expected)) {
      const button = page.getByRole("button", { name: label, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(chart).toHaveAttribute("data-granularity", granularity);
      const n = Number(await chart.getAttribute("data-points"));
      expect(n, label).toBeGreaterThanOrEqual(min);
      expect(n, label).toBeLessThanOrEqual(max);
      await expect(page.getByTestId("range-change")).toContainText("since");
    }
    await expect(page.getByTestId("range-change")).toContainText("since 5 Jan 1962");
  });

  test("chart draws, with only the legend below it", async ({ page }) => {
    await expect(page.locator("[data-testid=price-chart] canvas").first()).toBeVisible();
    const chart = page.getByRole("region", { name: "Price history of KO" });
    await expect(chart.getByTestId("chart-legend")).toBeVisible();
    await expect(chart.getByText("Data table")).toHaveCount(0);
    await expect(chart.getByText(/adjusted for splits|News available from|a number counts/)).toHaveCount(0);
    // No TradingView logo on the chart; the footer carries the attribution and link instead.
    await expect(page.locator("[data-testid=price-chart] a[href*='tradingview.com']")).toHaveCount(0);
    const credit = page.getByRole("contentinfo").getByRole("link", { name: /TradingView Lightweight Charts/ });
    await expect(credit).toHaveAttribute("href", "https://www.tradingview.com/");
    await expect(page.getByRole("contentinfo")).toContainText("© TradingView, Inc.");
  });

  test("screenshot", async ({ page }, info) => {
    await page.getByTestId("price-chart").locator("canvas").first().waitFor();
    await page.mouse.move(0, 0); // no crosshair in the picture
    await page.screenshot({ path: `e2e/screenshots/m4-ko-${info.project.name}.png`, fullPage: true });
  });
});

test.describe("routing", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("lower-case tickers redirect to the canonical URL", async ({ page }) => {
    await page.goto("/stock/ko");
    await expect(page).toHaveURL(/\/stock\/KO$/);
  });

  test("an old ticker redirects to the current one", async ({ page }) => {
    await page.goto("/stock/FB");
    await expect(page).toHaveURL(/\/stock\/META$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Example Platforms Inc.");
  });

  test("the header names the exchange", async ({ page }, info) => {
    const header = page.getByRole("region", { name: "Coca-Cola" });
    await expect(header.getByText("KO · NYSE · Consumer Staples")).toBeVisible();
    await page.goto("/stock/META");
    await expect(page.getByText("META · Nasdaq · Communication Services")).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/nasdaq-stock-${info.project.name}.png` });
  });

  test("a delisted stock keeps its page with a banner", async ({ page }) => {
    await page.goto("/stock/OLDCO");
    await expect(page.getByText(/Delisted/).first()).toBeVisible();
    await expect(page.getByTestId("last-close")).toBeVisible();
  });

  test("unknown tickers are 404", async ({ page }) => {
    const res = await page.goto("/stock/ZZZZQ");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Stock not found" })).toBeVisible();
  });
});

test.describe("M4: filings and fundamentals", () => {
  test.beforeEach(async ({ page }) => login(page));

  test("market cap and P/E from SEC data", async ({ page }) => {
    // 94.18 × 4.3B shares; EPS TTM = (3.00 − 0.75 − 0.85 − 0.85) + 0.90 + 1.00 + 0.95 = 3.40
    await expect(page.getByTestId("stat-market-cap")).toHaveText("$405.0B");
    await expect(page.getByTestId("stat-pe")).toHaveText("27.7");
    await expect(page.getByTestId("stat-pe").locator("xpath=..")).toHaveAttribute(
      "title", /\$3\.40, diluted/,
    );
  });

  test("yellow dots for the filings in range", async ({ page }) => {
    const all = (await dots(page)).filter((d) => d.kind === "filing"); // red dots: M7 spec
    // 1Y range (11 Dec 2025 – 11 Dec 2026): 4 earnings days, 4 report days, 1 extra 8-K.
    expect(all.flatMap((d) => d.times).sort()).toEqual([
      "2026-01-27", "2026-01-29", "2026-04-27", "2026-04-29", "2026-07-27", "2026-07-29",
      "2026-10-27", "2026-10-29", "2026-11-24",
    ]);
    // At this zoom, 27 Oct (2 filings) and 29 Oct (the 10-Q) would overlap: one dot of 3.
    const oct = all.find((d) => d.times.includes("2026-10-27"))!;
    expect(oct.times).toEqual(["2026-10-27", "2026-10-29"]);
    expect(oct.count).toBe(3);
    await expect(page.getByTestId("chart-legend")).toContainText("SEC filing");
  });

  test("a grouped dot opens a popover with its filings", async ({ page }, info) => {
    await selectRange(page, "3M");
    const dot = await openDot(page, "2026-10-27");
    // Desktop is wide enough at 3M for 27 Oct to be a dot of its own; a phone still merges it with 29 Oct.
    const merged = info.project.name === "phone";
    expect(dot.times).toEqual(merged ? ["2026-10-27", "2026-10-29"] : ["2026-10-27"]);
    expect(dot.count).toBe(merged ? 3 : 2);
    const pop = page.getByTestId("event-popover");
    await expect(pop.getByRole("heading")).toContainText(
      merged ? "27 Oct 2026 – 29 Oct 2026 · 3 events" : "27 Oct 2026 · 2 events",
    );
    const items = pop.getByTestId("popover-item");
    await expect(items).toHaveCount(dot.count);
    await expect(items.nth(0)).toContainText("Earnings release");
    await expect(items.nth(0)).toContainText("27 Oct 2026, 6:58 AM ET");
    await expect(items.nth(1)).toContainText("8-K — Regulation FD disclosure (Item 7.01)");
    await expect(items.nth(1)).toContainText("10:00 AM ET");
    const link = items.nth(0).getByRole("link");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await page.keyboard.press("Escape");
    await expect(pop).toBeHidden();
  });

  test("a merged dot lists every filing behind it", async ({ page }) => {
    await openDot(page, "2026-10-27"); // 1Y: merged with 29 Oct
    const pop = page.getByTestId("event-popover");
    await expect(pop.getByRole("heading")).toContainText("27 Oct 2026 – 29 Oct 2026 · 3 events");
    await expect(pop.getByTestId("popover-item")).toHaveCount(3);
    await expect(pop.getByTestId("popover-item").nth(2)).toContainText("10-Q");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(pop).toBeHidden();
  });

  test("the Max range groups dots by week", async ({ page }) => {
    await selectRange(page, "Max");
    await expect(page.getByTestId("price-chart")).toHaveAttribute("data-granularity", "weekly");
    const weekly = (await dots(page)).filter((d) => d.kind === "filing");
    const filings = weekly.reduce((n, d) => n + d.count, 0);
    expect(filings).toBe(40 * 2 + 2); // every visible filing, none lost to grouping
    expect(weekly.some((d) => d.count >= 2)).toBe(true);
  });

  test("the list of filings: newest first, amendments hidden, folded by year", async ({ page }) => {
    const list = page.getByTestId("event-links");
    const rows = list.getByTestId("event-row");
    await expect(rows.first()).toContainText("Directors or officers change");
    await expect(list.getByText("Earnings release").first()).toBeVisible();
    await expect(list).not.toContainText("10-Q/A");
    await expect(list.getByText("10-K", { exact: true }).first()).toBeAttached();
    const y2019 = list.locator("details", { has: page.locator("summary", { hasText: "2019" }) });
    await expect(y2019.getByTestId("event-row").first()).toBeHidden();
    await y2019.locator("summary").click();
    await expect(y2019.getByTestId("event-row")).toHaveCount(8);
  });

  test("the current year has its own header, and shows 15 rows before \"Show more\"", async ({ page }, info) => {
    const list = page.getByTestId("event-links");
    const years = list.getByTestId("event-year");
    const y2026 = years.first();
    await expect(y2026.locator("summary")).toContainText("2026");
    await expect(y2026).toHaveAttribute("open", "");
    await expect(years.nth(1)).not.toHaveAttribute("open", "");
    const total = Number((await y2026.locator("summary .muted").innerText()).replace(/\D/g, ""));
    expect(total).toBeGreaterThan(15);
    const rows = y2026.getByTestId("event-row");
    await expect(rows).toHaveCount(total);
    await expect(rows.nth(14)).toBeVisible();
    await expect(rows.nth(15)).toBeHidden();
    const more = y2026.getByRole("button", { name: /Show more/ });
    await expect(more).toHaveText(`Show more (${total - 15})`);

    await y2026.scrollIntoViewIfNeeded();
    await list.screenshot({ style: NO_SECTION_MENU, path: `e2e/screenshots/event-years-${info.project.name}.png`, animations: "disabled" });

    await more.click();
    await expect(more).toHaveCount(0);
    await expect(rows.nth(total - 1)).toBeVisible();
    // The year header folds it away again.
    await y2026.locator("summary").click();
    await expect(rows.first()).toBeHidden();
  });

  test("screenshot with a grouped dot's popover open", async ({ page }, info) => {
    await selectRange(page, "3M");
    await page.mouse.move(0, 0);
    await openDot(page, "2026-10-27");
    const path = `e2e/screenshots/m4-ko-popover-${info.project.name}.png`;
    if (info.project.name === "phone") {
      await page.screenshot({ path, animations: "disabled" }); // the bottom sheet
    } else {
      await page.getByTestId("price-chart").locator("xpath=../..").screenshot({ path, animations: "disabled" });
    }
  });
});

test.describe("M4: n/a fundamentals", () => {
  test.beforeEach(async ({ page }) => login(page, "/stock/KO"));

  test("a 20-F filer shows n/a with the foreign-issuer tooltip", async ({ page }) => {
    await page.goto("/stock/FRGN");
    for (const id of ["stat-market-cap", "stat-pe"]) {
      await expect(page.getByTestId(id)).toHaveText("n/a");
      await expect(page.getByTestId(`${id}-reason`)).toHaveText("Foreign issuer");
      await expect(page.getByTestId(id).locator("xpath=..")).toHaveAttribute(
        "title", /foreign issuers\. They file 20-F or 40-F/,
      );
    }
  });

  test("BRK.A shows n/a with the share-class tooltip", async ({ page }) => {
    await page.goto("/stock/BRK.A");
    for (const id of ["stat-market-cap", "stat-pe"]) {
      await expect(page.getByTestId(id)).toHaveText("n/a");
      await expect(page.getByTestId(`${id}-reason`)).toHaveText("Several share classes");
      await expect(page.getByTestId(id).locator("xpath=..")).toHaveAttribute(
        "title", /one share count per class/,
      );
    }
  });

  test("BRK.B falls back to Yahoo Finance figures", async ({ page }, info) => {
    await page.goto("/stock/BRK.B");
    await expect(page).toHaveURL(/\/stock\/BRK\.B$/);
    await expect(page.getByTestId("stat-pe")).toHaveText("15.0");
    await expect(page.getByTestId("stat-market-cap")).toHaveText(/^\$[\d.]+[BT]$/);
    for (const id of ["stat-market-cap", "stat-pe"]) {
      await expect(page.getByTestId(`${id}-reason`)).toHaveText("Yahoo Finance");
    }
    await expect(page.getByTestId("stat-market-cap").locator("xpath=..")).toHaveAttribute(
      "title", /From Yahoo Finance: last close × 2\.00B shares, every share class/,
    );
    // Our SIC-based sector next to Yahoo's sector and industry.
    await expect(page.getByTestId("stat-sector")).toHaveText("Financials");
    await expect(page.getByTestId("stat-sector-reason"))
      .toHaveText("SIC 6331 · Fire, Marine & Casualty Insurance");
    await expect(page.getByTestId("stat-sector-yahoo")).toHaveText("Financial Services");
    await expect(page.getByTestId("stat-sector-yahoo-reason")).toHaveText("Insurance - Diversified");
    await page.getByRole("region", { name: "Key stats" }).screenshot({
      path: `e2e/screenshots/yahoo-brk-b-stats-${info.project.name}.png`,
    });
  });
});
