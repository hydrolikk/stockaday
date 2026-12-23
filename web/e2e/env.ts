// Test-only settings. The URLs reuse the local docker roles (see .env.example / db/init).
export const E2E_DB = "tickerday_e2e";
export const PORT = 3100;
export const SITE_PASSWORD = "e2e-password";
export const SESSION_SECRET = "e2e-session-secret-not-used-anywhere-else-0123456789";
export const VISIT_COUNTER = "e2e0c0c0c0c0c0c0"; // the folder of the visit counter's addresses (lib/visitCounter.ts)
export const REVALIDATE_SECRET = "e2e-revalidate-secret-not-used-anywhere-else-42";

function withDb(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

export const adminUrl = () =>
  process.env.TEST_DATABASE_ADMIN_URL ?? "postgresql://postgres:postgres_dev@localhost:5432/postgres";
export const ownerUrl = () => withDb(adminUrl(), E2E_DB).replace("postgres:postgres_dev@", "jobs_rw:jobs_rw_dev@");
export const readOnlyUrl = () => withDb(adminUrl(), E2E_DB).replace("postgres:postgres_dev@", "web_ro:web_ro_dev@");
export const accountsUrl = () =>
  withDb(adminUrl(), E2E_DB).replace("postgres:postgres_dev@", "web_app:web_app_dev@");

// Accounts (SPEC §5.6) run on the fake sign-in and fake Stripe in e2e.
export const ADMIN_EMAIL = "admin@example.com";
export const UNCONFIRMED_ADMIN_EMAIL = "unverified-admin@example.com"; // listed, but not confirmed
export const MEMBER_EMAIL = "member@example.com"; // seeded with free access (seed.sql)
export const PLAN_PRICE_LABEL = "$9 a month";
