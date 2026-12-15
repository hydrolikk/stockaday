import { type Page, expect } from "@playwright/test";
import { SITE_PASSWORD } from "./env";

/** Signs in through the password page, landing on `next`. */
export async function login(page: Page, next = "/stock/KO") {
  await page.goto(next);
  await expect(page).toHaveURL(/\/login(\?next=|$)/);
  await page.getByLabel("Password").fill(SITE_PASSWORD);
  await page.getByRole("button", { name: "Enter" }).click();
  await page.waitForURL(`**${next}`);
}

export interface Dot { times: string[]; count: number; x: number; y: number; kind: string }

export async function dots(page: Page): Promise<Dot[]> {
  const chart = page.getByTestId("price-chart");
  await expect(chart).toHaveAttribute("data-dots", /times/);
  return JSON.parse((await chart.getAttribute("data-dots"))!) as Dot[];
}

export async function openDot(page: Page, time: string): Promise<Dot> {
  const dot = (await dots(page)).find((d) => d.times.includes(time));
  expect(dot, `a dot on ${time}`).toBeTruthy();
  await page.getByTestId("price-chart").click({ position: { x: dot!.x, y: dot!.y } });
  await expect(page.getByTestId("event-popover")).toBeVisible();
  return dot!;
}

export async function selectRange(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-pressed", "true");
}
