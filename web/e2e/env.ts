// Test-only settings. The URLs reuse the local docker roles (see .env.example / db/init).
export const E2E_DB = "tickerday_e2e";
export const PORT = 3100;
export const SITE_PASSWORD = "e2e-password";
export const SESSION_SECRET = "e2e-session-secret-not-used-anywhere-else-0123456789";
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
