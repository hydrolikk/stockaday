import { type Page, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { MEMBER_EMAIL, SITE_PASSWORD, ownerUrl } from "./env";

/** Signs in with the fake test sign-in (AUTH_FAKE=1), or signs out with null. */
export async function signInAs(page: Page, email: string | null) {
  const res = email
    ? await page.request.post("/api/test/sign-in", { data: { email } })
    : await page.request.post("/api/test/sign-out");
  expect(res.ok()).toBe(true);
}

/**
 * Passes the password page, landing on `next`. Signed in as a member by default, so every
 * stock is open; `as: null` stays a free visitor, or pass another email.
 */
export async function login(page: Page, next = "/stock/KO", { as = MEMBER_EMAIL }: { as?: string | null } = {}) {
  if (as) await signInAs(page, as);
  await page.goto(next);
  await expect(page).toHaveURL(/\/login(\?next=|$)/);
  await page.getByLabel("Password").fill(SITE_PASSWORD);
  await page.getByRole("button", { name: "Enter" }).click();
  await page.waitForURL(`**${next}`);
}

export interface Dot { times: string[]; count: number; x: number; y: number; kind: string }

/**
 * Where the chart drew its dots. Waits until they belong to the range and chart type on screen
 * (after a range button, the old view's positions linger for a frame) and have stopped moving.
 */
export async function dots(page: Page): Promise<Dot[]> {
  const chart = page.getByTestId("price-chart");
  await expect(chart).toHaveAttribute("data-dots", /times/);
  let last = "";
  await expect.poll(async () => {
    const [view, drawn, now] = await chart.evaluate((el) =>
      [el.dataset.view, el.dataset.dotsView, el.dataset.dots ?? ""]);
    const settled = view === drawn && now === last;
    last = now;
    return settled;
  }, { intervals: [100] }).toBe(true);
  return JSON.parse(last) as Dot[];
}

export async function openDot(page: Page, time: string): Promise<Dot> {
  const dot = (await dots(page)).find((d) => d.times.includes(time));
  expect(dot, `a dot on ${time}`).toBeTruthy();
  await page.getByTestId("price-chart").click({ position: { x: dot!.x, y: dot!.y } });
  await expect(page.getByTestId("event-popover")).toBeVisible();
  return dot!;
}

/** Picks a chart view. On phones the views sit in a menu behind one button, so it opens it first. */
export async function selectChartType(page: Page, label: string) {
  const toggle = page.getByTestId("chart-type-toggle");
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole("group", { name: "Chart type" }).getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByTestId("price-chart")).toHaveAttribute("data-chart-type", /.+/);
}

export async function selectRange(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-pressed", "true");
}

/** Runs `fn` while holding a Postgres advisory lock, so tests of several workers take turns. */
async function withLock<T>(key: number, fn: (db: postgres.Sql) => Promise<T>): Promise<T> {
  const db = postgres(ownerUrl(), { max: 1, onnotice: () => {} });
  try {
    await db`SELECT pg_advisory_lock(${key})`;
    return await fn(db);
  } finally {
    await db`SELECT pg_advisory_unlock(${key})`.catch(() => {});
    await db.end();
  }
}

/** For the test that deletes today's pick and the vote tests, which need it. */
export const withTodayPickLock = <T>(fn: (db: postgres.Sql) => Promise<T>) => withLock(4242, fn);

/** For the tests that wind back what a seeded player has seen: both screen sizes share the players. */
export const withSeenLock = <T>(fn: (db: postgres.Sql) => Promise<T>) => withLock(4343, fn);

/** For the tests that read or change the whole Lifestyle list. */
export const withLifestyleLock = <T>(fn: (db: postgres.Sql) => Promise<T>) => withLock(4243, fn);

/** Opens today's stock on its own page and says which it is. Locked: another test could change the
 * pick between reading it and opening the page. */
export async function openTodaysStock(page: Page): Promise<string> {
  return withTodayPickLock(async () => {
    await page.goto("/");
    const ticker = await page.getByTestId("pick-banner").getAttribute("data-ticker");
    expect(ticker).toBeTruthy();
    await page.goto(`/stock/${ticker}`);
    return ticker!;
  });
}

/** For pictures of a section taller than the screen: the section menu, which stays at the top of the
 * screen, would be drawn across it. */
export const NO_SECTION_MENU = "[data-section-menu] { visibility: hidden; }";

/** Runs `fn` with a database connection as the owner (for test setup and checks). */
export async function withDb<T>(fn: (db: postgres.Sql) => Promise<T>): Promise<T> {
  const db = postgres(ownerUrl(), { max: 1, onnotice: () => {} });
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

const COVER = readFileSync(path.join(__dirname, "fixtures", "cover.svg"));
// Amazon's answer for a product it has no image of: a 1×1 GIF.
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Answers Amazon's image server for the Lifestyle images: tests never touch the network. */
export async function fakeCovers(page: Page) {
  await page.route("https://m.media-amazon.com/**", (route) => {
    const missing = route.request().url().includes("B000000004");
    return route.fulfill(missing
      ? { status: 200, contentType: "image/gif", body: PIXEL }
      : { status: 200, contentType: "image/svg+xml", body: COVER });
  });
}
