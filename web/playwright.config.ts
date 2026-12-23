import { defineConfig, devices } from "@playwright/test";
import {
  ADMIN_EMAIL, PLAN_PRICE_LABEL, PORT, REVALIDATE_SECRET, SESSION_SECRET, SITE_PASSWORD, UNCONFIRMED_ADMIN_EMAIL,
  VISIT_COUNTER, accountsUrl, readOnlyUrl,
} from "./e2e/env";

// As Vercel sets it at build time.
const counter = Object.fromEntries(Object.entries({ scriptSrc: "script.js", viewEndpoint: "view", eventEndpoint: "event", sessionEndpoint: "session" })
  .map(([key, file]) => [key, `${VISIT_COUNTER}/${file}`]));

// Runs a production build against a seeded throwaway database (see e2e/global-setup.ts).
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      WEB_DATABASE_URL: readOnlyUrl(), SITE_PASSWORD, SESSION_SECRET, REVALIDATE_SECRET,
      ACCOUNTS_DATABASE_URL: accountsUrl(), AUTH_FAKE: "1", STRIPE_FAKE: "1",
      ADMIN_EMAILS: `${ADMIN_EMAIL},${UNCONFIRMED_ADMIN_EMAIL}`, GOOGLE_SIGN_IN: "1", PLAN_PRICE_LABEL, AMAZON_ASSOCIATE_TAG: "test-20", BOOKING_AFFILIATE_ID: "1234567",
      SEEKING_ALPHA_AFFILIATE_URL: "https://example.com/sa?symbol={ticker}&aff=e2e",
      SIMPLY_WALL_ST_AFFILIATE_URL: "https://example.com/sws?aff=e2e",
      NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG: JSON.stringify({ analytics: counter }),
      LEADERBOARD_MIN_VOTES: "3", PROFILE_SECTOR_MIN: "2",
    },
  },
});
