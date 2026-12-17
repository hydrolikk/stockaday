import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { PORT, REVALIDATE_SECRET, ownerUrl, readOnlyUrl } from "./env";
import { login } from "./helpers";

// M8: the revalidation endpoint, the nightly job that calls it, and the read-only web role.
const root = path.resolve(__dirname, "../..");

test.describe("M8: revalidation", () => {
  test("the endpoint needs the secret, not a session", async ({ request }) => {
    const url = "/api/revalidate";
    expect((await request.post(url)).status()).toBe(401);
    const wrong = await request.post(url, { headers: { Authorization: "Bearer nope" } });
    expect(wrong.status()).toBe(401);
    const ok = await request.post(url, { headers: { Authorization: `Bearer ${REVALIDATE_SECRET}` } });
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toMatchObject({ revalidated: true });
    expect(ok.headers()["x-robots-tag"]).toContain("noindex");
    // Every other API route still needs the password.
    expect((await request.get("/api/search?q=ko")).status()).toBe(401);
  });

  test("stock pages show new data at once, and jobs.revalidate still succeeds", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "writes to the database: run once");
    const db = postgres(ownerUrl(), { max: 1, onnotice: () => {} });
    const headline = `Revalidation check ${Date.now()}`;
    try {
      await login(page, "/stock/KOF");
      const events = page.getByTestId("event-links");
      await expect(events).toBeVisible();
      await db`
        INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,
                                   headline_key, source, url, session_date)
        VALUES (7, 'finnhub', 'e2e-revalidate', '2026-12-10 14:00+00', ${headline},
                ${headline.toLowerCase()}, 'Example Wire', 'https://news.example.com/kof/r',
                '2026-12-10')`;
      // Stock pages render per request since accounts (SPEC §5.6): no cache to wait for.
      await page.reload();
      await expect(events).toContainText(headline);

      execFileSync("uv", ["run", "--project", "jobs", "python", "-m", "jobs.revalidate"], {
        cwd: root, stdio: "pipe",
        env: {
          ...process.env, DATABASE_URL: ownerUrl(),
          SITE_URL: `http://localhost:${PORT}`, REVALIDATE_SECRET,
        },
      });
      await page.reload();
      await expect(events).toContainText(headline);
      const runs = await db<{ status: string }[]>`
        SELECT status FROM job_runs WHERE job = 'revalidate' ORDER BY run_id DESC LIMIT 1`;
      expect(runs[0]?.status).toBe("success");
    } finally {
      await db`DELETE FROM news_articles WHERE provider_id = 'e2e-revalidate'`;
      await db.end();
    }
  });
});

test("M8: the website's database role cannot write", async () => {
  const db = postgres(readOnlyUrl(), { max: 1, onnotice: () => {} });
  try {
    await expect(db`INSERT INTO job_runs (job, status) VALUES ('web', 'running')`)
      .rejects.toThrow(/permission denied/);
    await expect(db`DELETE FROM stock_of_the_day`).rejects.toThrow(/permission denied/);
    const [{ n }] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM securities`;
    expect(n).toBeGreaterThan(0);
  } finally {
    await db.end();
  }
});
