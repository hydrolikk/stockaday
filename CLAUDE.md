# CLAUDE.md

Spec: `SPEC.md`. Monorepo: `web/` (Next.js + TypeScript), `jobs/` (Python, uv), `db/migrations/`, `shared/`.

## Commands

Setup:
```bash
cp .env.example .env
docker compose up -d db
uv sync --project jobs
npm ci --prefix web
uv run --project jobs python -m jobs.migrate
```

Test:
```bash
uv run --project jobs ruff check jobs && uv run --project jobs mypy jobs
uv run --project jobs pytest jobs            # unit + integration (needs docker db); no network
uv run --project jobs pytest jobs -m live    # live smoke tests against Yahoo/SEC/Finnhub (manual only)
npm test --prefix web                        # vitest
npm run lint --prefix web && npm run typecheck --prefix web
npm run e2e --prefix web -- --trace off      # playwright: builds the site, seeds a throwaway db, writes web/e2e/screenshots/
```

Dev server: `npm run dev --prefix web` → http://localhost:3000 (reads the repo-root `.env`; needs `SITE_PASSWORD` and `SESSION_SECRET`). Stop it before `npm run e2e`.

Jobs (each lands in the milestone that builds it; see SPEC §8):
```bash
uv run --project jobs python -m jobs.universe            # NYSE and Nasdaq listings; --max-new 800 as nightly does
uv run --project jobs python -m jobs.prices backfill     # resumable
uv run --project jobs python -m jobs.prices nightly      # also rebuilds a session Yahoo left empty, from hourly prices
uv run --project jobs python -m jobs.sec
uv run --project jobs python -m jobs.sec --refetch-facts   # download every companyfacts again (--tickers to limit)
uv run --project jobs python -m jobs.news
uv run --project jobs python -m jobs.insiders           # Form 4 insider trades listed by sec; --limit, --max-minutes
uv run --project jobs python -m jobs.stats              # also asks Yahoo for sectors and missing market cap/EPS; --no-fetch
uv run --project jobs python -m jobs.financials         # statement items per FY + TTM; prints tag coverage
uv run --project jobs python -m jobs.analytics
uv run --project jobs python -m jobs.scores             # risk and outlook (SPEC §6.7); weekly, Sundays; --no-fetch keeps the stored Fama-French factors
uv run --project jobs python -m jobs.summary            # AI summary for today's/tomorrow's pick; --tickers KO --dry-run
uv run --project jobs python -m jobs.blog               # weekly blog draft (Sundays); --dry-run, --force, --date
uv run --project jobs python -m jobs.pick              # today's row if missing, then tomorrow's
uv run --project jobs python -m jobs.pick --guard      # pick-guard: today's row only
uv run --project jobs python -m jobs.bots              # the robot players' votes on today's pick (pick-guard); --date
uv run --project jobs python -m jobs.bots --train      # refits the model robots, prints their walk-forward backtest (weekly)
uv run --project jobs python -m jobs.votes             # scores the votes whose week or 90 days are over, awards XP; --rebuild-xp
uv run --project jobs python -m jobs.compact
uv run --project jobs python -m jobs.revalidate         # asks SITE_URL to rebuild pages; no-op if unset
uv run --project jobs python -m jobs.health             # coverage, sanity, picks, web_ro reads market data only
uv run --project jobs python -m jobs.nightly            # all nightly steps in order; --skip STEP ...
uv run --project jobs python -m jobs.inspect KO         # debug view of one stock
uv run --project jobs python -m jobs.demo              # public demo: simulated data into DEMO_DATABASE_URL (SPEC §5.5)
```

## Rules
- Run every command from the repo root (`python -m jobs.x` imports `jobs` from there).
- The website reads market data only via the read-only role (`web/lib/db.ts`). Its only writes are the account tables, votes, name reports, blocked players, private leaderboards, watchlists, streaming links, streamers' pictures, blog posts, Lifestyle items and categories, and rate limits (SPEC §5.6), via the `web_app` role (`web/lib/accountsDb.ts`). It never calls Yahoo, SEC, Finnhub or Nasdaq; it calls only Neon Auth and Stripe, for accounts, Twitch and Kick, only when a player links a channel (SPEC §5.11: the token is revoked at once), and Sentry for errors (off without a DSN, never with personal data).
- Only `jobs/providers/yahoo.py` imports `yfinance`; only `jobs/providers/finnhub.py` talks to Finnhub; only `jobs/providers/french.py` to the Kenneth R. French Data Library. Everything else uses the `PriceProvider` / `NewsProvider` / `FactorProvider` interfaces.
- Never republish the Fama-French factor returns (SPEC §2.8): not on a page, not in this public repo. Pages show only what we calculate from them.
- `yfinance` is pinned to an exact version. Always pass `auto_adjust=False, actions=True`. Upgrade only after `pytest -m live` passes.
- All SEC requests go through the shared client (≤ 5 req/s, `User-Agent` from `SEC_USER_AGENT`).
- Tests never touch the network. Record fixtures instead.
- Schema changes go in a new numbered file in `db/migrations/`. Never edit a migration that has already been applied. A new table is closed to `web_ro`: its migration grants SELECT if the pages read it, or it joins `PRIVATE_TABLES` (`jobs/health.py`) and `db/grants_web_ro.sql`.
- Never delete rows from `securities`. Delisted stocks get `is_active = false` and keep their history.
- Never store article text or summaries of articles. Store only headline, source, timestamp and URL. The company summary (SPEC §6.5) is our own text from headlines, filings and prices: never send it article text.
- Only `jobs/summary/service.py` talks to the Claude API (`ClaudeJson`; the weekly blog uses it too, and `ClaudeResearch`, its web search, which only the blog uses). Its research notes are never stored. Tests use a fake writer.
- Timestamps are `timestamptz` in UTC. Session dates are America/New_York trading days (SPEC §6.1). Pick dates are UTC dates.
- The fallback-pick hash exists in Python and TypeScript. Change both together and keep `shared/fallback_vectors.json` passing in both test suites.
- The repo is public: e2e tests and committed screenshots use fake seeded prices (`web/e2e/seed.sql`), never real market data.
- The legal pages (SPEC §5.8) must match what the code does: a new service, cookie or data store updates `/privacy` in the same change. Operator details come from env vars, never the repo.
- Never commit `.env` or any secret. Add new variables to `.env.example`.
- A milestone is done when all tests pass (show the output), UI work has desktop and phone screenshots, and the work is committed.
