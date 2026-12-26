# Deploying (milestone 8)

The site runs on three free services: **Neon** (Postgres), **Vercel** (the website) and
**GitHub Actions** (the data jobs). This is the one-time setup, then the M8 acceptance checks.
Run the commands on your own computer, from the repo root.

Account screens change often: where a step names a button or menu, look for its equivalent.
The checks at the end tell you whether it worked.

You will create these values. Keep them in a password manager; none of them goes in the repo.

| Value | Used by |
|---|---|
| `DATABASE_URL`: Neon, jobs role, **direct** (non-pooled) connection | GitHub Actions secret |
| `WEB_DATABASE_URL`: Neon, `web_ro`, **pooled** connection | Vercel |
| `SITE_PASSWORD`: the password you type to enter the site | Vercel |
| `SESSION_SECRET`: `openssl rand -hex 32` | Vercel |
| `REVALIDATE_SECRET`: `openssl rand -hex 32`, the **same** value in both places | Vercel and GitHub Actions |
| `SEC_USER_AGENT`, `FINNHUB_API_KEY`: as in your `.env` | GitHub Actions secrets |
| `ANTHROPIC_API_KEY`: a Claude API key (M10, see below) | GitHub Actions secret |
| `SITE_URL`: e.g. `https://your-project.vercel.app` | GitHub Actions **variable** |

## 1. Neon: database and roles

1. Create a Neon project. Pick an AWS US East region: Vercel's functions run in Washington,
   D.C. (`iad1`) by default, and the two should be close.
2. Create a database named `tickerday`. Its owner role (the one the console made, or one you
   add in the console) is the **jobs role**. Copy its **direct** connection string, the one
   without `-pooler` in the host: this is `DATABASE_URL`.

   The jobs need the direct connection. psycopg prepares statements, and a pooled
   connection in transaction mode cannot keep them.
3. Use Neon's Launch plan (or larger). The data is about 1 GB after M9 and grows toward
   1.5–2 GB as the news backfill completes (SPEC §3.6); the free plan's 1 GB cap makes the
   nightly writes fail. The health check warns at 2.4 GB of a 3 GB budget.
4. Create the website role **with SQL**, not in the console. Roles made in the console may
   get wider rights, and this one must only read:

   ```bash
   WEB_PW=$(openssl rand -base64 24 | tr -d '/+=')
   psql "$DATABASE_URL" -c "CREATE ROLE web_ro LOGIN PASSWORD '$WEB_PW'"
   echo "$WEB_PW"   # save it: it goes into WEB_DATABASE_URL
   ```

   `WEB_DATABASE_URL` is the **pooled** connection string (host with `-pooler`) with `web_ro`
   and this password in place of the owner's.

## 2. Copy the local database to Neon

Your local database holds the five-year price backfill (SPEC §4.1), so it is copied once
instead of downloaded again. Run the nightly job locally first, so the copy is current.

```bash
pg_dump --format=custom --no-owner --no-acl \
  "postgresql://jobs_rw:jobs_rw_dev@localhost:5432/tickerday" -f tickerday.dump
pg_restore --no-owner --no-acl --dbname "$DATABASE_URL" tickerday.dump
psql "$DATABASE_URL" -f db/grants_web_ro.sql
DATABASE_URL="$DATABASE_URL" uv run --project jobs python -m jobs.migrate   # "Database is up to date."
DATABASE_URL="$DATABASE_URL" uv run --project jobs python -m jobs.health
```

`pg_dump` must be at least as new as the local server (16). If Neon runs a newer major
version, use that version's `pg_dump`.

The health check must show `web_ro role reads N tables, writes 0` (people's data is closed to it). Price coverage refers to
the last session in the copy. Delete `tickerday.dump` afterwards: it is not secret, but it is
large.

## 3. Vercel: the website

1. Import the GitHub repository into Vercel. Set **Root Directory** to `web`. The framework is
   detected as Next.js; keep the default build command.
2. Add these environment variables for **Production**: `WEB_DATABASE_URL`, `SITE_PASSWORD`,
   `SESSION_SECRET` and `REVALIDATE_SECRET` (32+ characters: the endpoint refuses shorter
   secrets).
3. Set the functions' region to the one nearest your Neon region (project settings,
   Functions).
4. Deploy, then note the production URL, `https://<project>.vercel.app`. That is `SITE_URL`.

## 4. GitHub: secrets and the schedules

```bash
gh secret set DATABASE_URL          # paste the direct jobs-role URL
gh secret set SEC_USER_AGENT
gh secret set FINNHUB_API_KEY
gh secret set REVALIDATE_SECRET     # the same value as on Vercel
gh secret set ANTHROPIC_API_KEY     # M10; optional: without it there is no company summary
gh variable set SITE_URL --body "https://<project>.vercel.app"
```

The workflows are already in the repo:

| Workflow | When (UTC) | Does |
|---|---|---|
| `nightly.yml` | 22:30 daily | `jobs.migrate`, then `jobs.nightly`: universe, prices, pick, votes, sec, insiders, news, stats, financials, analytics, revalidate, health |
| `pick-guard.yml` | 00:07 daily | `jobs.pick --guard`: today's row, if the nightly run missed it |
| `weekly.yml` | Sunday 03:00 | `jobs.compact` |

They share the concurrency group `data-jobs`, so they never overlap; a run that comes due
during another waits. GitHub may start scheduled runs late at busy times. The pick is stored
early in the nightly run (right after prices) for that reason.

GitHub emails you when a scheduled run fails. That goes to the account that last changed the
workflow's schedule, so check that it is yours. GitHub also disables schedules after 60 days
without a commit, and emails a warning first.

## 5. Acceptance (SPEC M8)

1. **The site works behind the password.** Open `SITE_URL` on a computer and on a phone: you
   land on `/login`, and the password opens the homepage and a stock page.
   `curl -sI "$SITE_URL/stock/KO"` shows a redirect to `/login`, and
   `curl -s "$SITE_URL/robots.txt"` disallows everything.
2. **A full scheduled run.** Wait for the 22:30 UTC run, or start it with
   `gh workflow run nightly.yml`. Its page shows a summary table with one row per step.
   Partial runs (some stocks failed, retried the next night) are listed above the table. The
   next morning the homepage shows the new pick. It was written the evening before: check
   `/past-picks`, or `SELECT * FROM stock_of_the_day ORDER BY pick_date DESC LIMIT 2`.
3. **A broken secret fails the run and emails you.** It is quickest with the pick guard:

   ```bash
   gh secret set DATABASE_URL --body "postgresql://nobody:wrong@localhost/none"
   gh workflow run pick-guard.yml      # fails in under a minute; GitHub emails you
   gh secret set DATABASE_URL          # paste the real value back
   gh workflow run pick-guard.yml      # passes
   ```

   A run you start by hand emails you if it fails, the same as a scheduled one.
4. **The website's role cannot write.**

   ```bash
   psql "$WEB_DATABASE_URL" -c "INSERT INTO job_runs (job, status) VALUES ('test', 'running')"
   # ERROR:  permission denied for table job_runs
   ```

   The nightly health step checks the same thing for every table, every night.
5. **Cost:** Neon's Launch plan, billed by usage (storage per GB-month, compute per hour);
   everything else is free: Vercel Hobby, Finnhub's free tier and GitHub Actions. A
   public repository's standard runners are free. Check each dashboard's usage page after the
   first week.

## Financial ratios (M9) in production

Nothing to run by hand. The first nightly run after the M9 merge applies migration 0007, which
flags every company for a fresh companyfacts download; that run's `sec` step downloads them
all (about 1,900 requests at 5 per second, plus parsing: expect the step to take 15–30 minutes
once), `financials` builds the statements and `analytics` the ratio cards. Afterwards:

- `uv run --project jobs python -m jobs.financials` (against Neon) prints the coverage report:
  per item, how many companies have an FY0 value, and the tickers missing a core item.
- `SELECT pg_size_pretty(pg_database_size(current_database()))` gives the new size: 993 MB on
  16 Dec 2026. That is above what Neon's free plan allows (1 GB per project, writes fail past
  it), so the project is now on the Launch plan, and `DB_STORAGE_LIMIT_MB` in
  `jobs/prices/health.py` is a 3 GB budget (SPEC §3.6).
- If the `sec` step stopped part-way, the next night continues: the flag is cleared company by
  company.

## Company summary (M10) in production

1. Create an API key at console.anthropic.com (Settings, API keys). That Console account is
   billed separately from claude.ai: add credit, and set a monthly spend limit (a few dollars
   is plenty: one request a night costs about $0.06).
2. Save it as the GitHub Actions secret `ANTHROPIC_API_KEY` (repository Settings, Secrets and
   variables, Actions; or `gh secret set ANTHROPIC_API_KEY`). Vercel does not need it: the
   website only reads the stored text.
3. Nothing else to run. The next nightly run applies migration 0008, and its `summary` step
   writes tomorrow's pick's summary; the pick guard after midnight writes today's if missing.
   Until the migration has run, the page simply has no summary section.

To write one again for some stocks (after a prompt change, say), run the **Company summary**
workflow by hand (Actions, Company summary, Run workflow) with their tickers, e.g. `PJT,AIT`.
Or locally against Neon:
`ANTHROPIC_API_KEY=... DATABASE_URL=... uv run --project jobs python -m jobs.summary --tickers KO`.
Without the key, the step prints that it skipped and succeeds.

## Day to day

- **Run a step by hand:** `gh workflow run nightly.yml`, or locally against Neon:
  `DATABASE_URL=... uv run --project jobs python -m jobs.<step>`.
- **Fresh pages now:** `SITE_URL=... REVALIDATE_SECRET=... DATABASE_URL=... uv run --project
  jobs python -m jobs.revalidate`. Pages also refresh by themselves every hour.
- **Rotate `REVALIDATE_SECRET`:** change it on Vercel, redeploy, then update the GitHub secret.
