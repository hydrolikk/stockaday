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
