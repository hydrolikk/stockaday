# SPEC — "Stock A Day" (stockaday.app)

A private, password-protected website that features one randomly chosen NYSE or Nasdaq stock per day and tells its story through a price chart annotated with news and SEC filings, key stats, a set of analytics and financial ratios. Built as a data-analytics portfolio piece.

Status: approved plan, no code yet. Decisions below come from the planning interview (all recommended defaults accepted).

---

## 1. Goals and non-goals

### Goals
1. **Stock of the day.** At 00:00 UTC each day the homepage features one stock, chosen at random from the eligible companies listed on the NYSE and Nasdaq, for 24 hours. No stock repeats within 365 days.
2. **Storytelling chart.** A price chart with adjustable ranges, red dots for news and yellow dots for official filings, each opening a popover.
3. **Key stats and analytics.** Market cap, P/E and the other key stats, plus an analytics section with documented formulas, including financial ratios from the annual reports (M9). This section is the portfolio showcase.
4. **A page for every stock** (`/stock/KO`), with search and autocomplete.
5. **Swappable data providers.** Prices and news sit behind interfaces, so moving from Yahoo to a licensed provider changes one module.
6. **Near-zero cost.** Free tiers of Vercel, GitHub Actions and Finnhub. Exceptions: Neon's paid Launch plan, since storage outgrew the free 1 GB in M9 (§3.6); and the Claude API for the daily company summary, about $2 a month (M10, §6.5).
7. **Reliable unattended operation.** Nightly jobs, retries, health checks and email alerts.
8. **Works on phones** as well as on desktop.

### Non-goals (v1)
- Real-time or intraday prices. Data is daily end-of-day only.
- User accounts, watchlists or portfolios. There is one shared site password.
- Exchanges other than the NYSE and Nasdaq (NYSE American, NYSE Arca, Cboe and over-the-counter stocks). ETFs, funds, preferreds, warrants, units, rights and pre-merger SPACs are excluded.
- Market cap and P/E from SEC data for foreign issuers (ADRs) and multi-class companies. These come from Yahoo Finance instead when it has them (§6.2), and show "n/a" with an explanation when it doesn't.
- Storing article text or article summaries. Only headline, source, timestamp and URL are stored. The company summary (§6.5) is our own text, written from headlines, filings and prices, never from articles. The weekly blog (§5.7) may use Claude's web search for context; its notes are never stored and articles are never quoted.
- Investment advice, signals or recommendations.
- Public launch or monetization. Both require swapping the data providers first (see §2.7).

---

## 2. Data sources and licensing notes

### 2.1 Nasdaq Trader symbol directory (stock universe)
- **Two files,** pipe-delimited, whose last line is `File Creation Time: …`:
  - NYSE stocks: `https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt`, with the columns `ACT Symbol | Security Name | Exchange | CQS Symbol | ETF | Round Lot Size | Test Issue | NASDAQ Symbol`.
  - Nasdaq stocks: `https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt`, with the columns `Symbol | Security Name | Market Category | Test Issue | Financial Status | Round Lot Size | ETF | NextShares`. The market category is the tier: `Q` Global Select, `G` Global, `S` Capital Market. All three are kept.
- **Rows kept:** `Exchange = N` in the first file, every row of the second, with `ETF = N` and `Test Issue = N`. The exchange is stored in `securities.exchange` (`NYSE` or `Nasdaq`, migration 0032). A stock that changes exchange keeps its row and history; the change is logged as `moved`.
- **Further exclusions:** a rule-based classifier applied in order. The first rule that matches records the exclusion reason.
  1. Symbol-format rules for preferreds, warrants, units and rights, using `$`, `.W`/`.WS`, `.U` and `.R`/`.RT` suffixes. The exact suffix list is confirmed against the real file in M1. Nasdaq's symbols have no suffixes: its names end with the type of security after a dash ("Apple Inc. - Common Stock"), so rules on that part find its units, rights and preferreds.
  2. Security-name keywords: "Preferred", "Depositary Shares … Preferred", "Warrant", "Unit", "Right", "Notes due", "Debentures", "Fund" (closed-end funds) and "Acquisition Corp" (SPACs).
  3. SEC industry code (SIC) 6770 ("blank checks", i.e. SPACs), and companies that file N-CSR reports (registered funds the name rules missed). Available from M4; they apply on the `jobs.universe` run after `jobs.sec` has loaded the company. Until then, a Nasdaq company whose units are listed too counts as a SPAC, since SPACs sell a share and a fraction of a warrant together until they merge.
  4. A manual override table (`universe_overrides`) that forces include or exclude, with a reason. Migration 0032 includes 17 business development companies that Nasdaq labels "Closed End Fund" (Ares Capital and others: they file 10-Ks), two former funds that are now REITs, and one operating company with listed units.
- **New listings arrive in batches.** The nightly run adds at most 800 new stocks (`--max-new`, `jobs/nightly.py`): NYSE first, then Nasdaq's tiers from the largest companies to the smallest. Nasdaq's 3,150 or so companies therefore take four nights, while prices, SEC filings and news keep up within the workflow's time limit. An exchange's first load is not logged as thousands of `added` rows.
- **Kept on purpose:** REITs, MLPs and limited partnerships, and each share class as its own stock (BRK.A and BRK.B are separate).
- **Licensing:** a public file published for market participants. There is no licence restriction on reading it.

### 2.2 SEC EDGAR (filings, CIK, SIC, shares outstanding, EPS)
- **Ticker → CIK map:** `https://www.sec.gov/files/company_tickers_exchange.json`.
- **Company submissions:** `https://data.sec.gov/submissions/CIK##########.json`. Gives the filing list (form, `acceptanceDateTime`, `items`, `primaryDocument`), SIC code, former names and the ticker list.
- **Company facts:** `https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json`. Gives `dei:EntityCommonStockSharesOutstanding`, `us-gaap:EarningsPerShareDiluted` (with `EarningsPerShareBasic` as fallback) and the related filing metadata. From M9 it also gives the financial-statement items behind the ratios (§6.4).
- **Rules:**
  - At most **5 requests/second**, half of SEC's 10/s limit, using one shared rate-limited client.
  - Every request sends a `User-Agent: <AppName> <contact email>` header. The email comes from the `SEC_USER_AGENT` environment variable and is never committed.
  - Retry with backoff on 429/5xx responses.
- **Forms stored:** 10-K, 10-Q, 8-K, 20-F, 6-K, **40-F** (Canadian issuers' annual report; added to your list), and their `/A` amendments.
- **Dots:** amendments are stored but not shown as dots.
- **Earnings releases:** an 8-K whose `items` contains `2.02` gets `is_earnings = true`. Foreign issuers announce earnings in 6-Ks, which have no item codes, so they have no earnings detection; earnings analytics show "n/a" for them.
- **Foreign filer:** an issuer whose latest annual report is a 20-F or 40-F (rather than a 10-K). Gets `is_foreign_filer = true` and fundamentals `n/a`.
- **Licensing:** US government data in the public domain, free to use with attribution as good practice.

### 2.3 Prices: Yahoo Finance via `yfinance`
- **Exact pinned version** of `yfinance`, recorded in `jobs/pyproject.toml` and the lockfile. Upgrades only after the live smoke tests (§7.4) pass.
- **Request settings:** always `auto_adjust=False, actions=True`.
- Yahoo returns OHLC **already adjusted for splits**, even with `auto_adjust=False`. We store that series plus the split and dividend events, and compute dividend-adjusted (total-return) series ourselves.
- **When a new split appears:** the nightly job flags that stock for a full history re-download, because every previously stored price for it is now on the wrong scale.
- **Benchmark:** the S&P 500 price index (`^GSPC`), stored in `benchmark_prices`.
- **Yahoo symbol format:** `BRK.B` → `BRK-B`. All conversion lives in `providers/yahoo.py`.
- **Licensing:** Yahoo's terms allow **personal use only**, which is why the site stays private. Yahoo also rate-limits cloud IP addresses, which is why the jobs treat partial updates as normal.

### 2.4 News: Finnhub (red dots)
- **Endpoint:** `GET /api/v1/company-news?symbol=KO&from=YYYY-MM-DD&to=YYYY-MM-DD`, with the key in `FINNHUB_API_KEY`.
- **Free tier:** **1 year of history** and **60 calls/minute**, for personal use. We throttle to 50/min.
- **Fields stored:** headline, source, published timestamp, URL and Finnhub's article id. **Never the summary or body.**
- **Retention:** 3 years, at most **5 articles per stock per session day**, de-duplicated by URL and normalized headline.
- **Implementation (M7):**
  - The key goes in the `X-Finnhub-Token` header, never in the URL. Requests are spaced 1.2 s apart (50/min); 429 and 5xx responses are retried after 2, 8 and 32 s. A 401 stops the run, since every stock would fail the same way. A 403 can be about one stock that Finnhub does not cover (seen live on a when-issued share), so the job then asks for AAPL: if that is refused too, the run stops; if not, the stock counts as failed and the others go on.
  - Requests cover at most 31 days, newest first.
  - **Full responses.** `/company-news` returns at most about 250 articles, the newest, and drops the rest without saying so. (Seen live: KO's 31-day windows came back with 244–249 articles covering only their last two weeks.) A response with 200 or more articles counts as full. The job then requests again from the window's start down to the oldest day that response reached, including that day, since its earliest articles (the ones the cap keeps) are missing. It repeats until a response is not full. If one day alone fills a response, that day's oldest articles cannot be reached: the day is logged and the job moves on. A busy stock costs about 2 requests per month instead of 1.
  - Backfill progress is saved after every response, so a run that stops inside a window resumes there.
  - Nightly: from `fetched_through − 2 days` to today; a stock seen for the first time gets the last month. Stocks that failed last night go first, then new stocks, then those waiting longest, so that the ones a short night leaves out come first in the next.
  - Backfill: within the run's time budget (`--max-minutes`, 150 in the nightly run, nightly part included), walk back one 31-day window at a time towards one year before today. Featured stocks (today's or a later pick) first, then the least backfilled.
  - De-duplication is per stock and session day: the same URL, or the same normalized headline (case, accents, punctuation and spacing ignored), is stored once. The cap keeps the 5 **earliest-published** articles of each session day.
  - Articles placed provisionally after the latest stored session are placed again once that session's prices arrive (as for filings).
  - A volume spike (§6.3 metric 5) counts as having nearby news with a filing or a headline on t or t−1.
- **Alternatives considered:**

| Source | History | Free limits | Verdict |
|---|---|---|---|
| yfinance `.news` | Latest ~10 items only | Yahoo limits | Possible fallback, no backfill |
| Marketaux | Unclear on free tier | 100 requests/day, 3 articles each | Too small |
| Alpha Vantage news | Some history | ~25 requests/day | Too small |
| GDELT | 2015 onward | Free, no key | Keyword search, not ticker; noisy |

### 2.5 Chart library: TradingView Lightweight Charts
- **License:** Apache-2.0. Attribution to TradingView is required. The chart hides the library's logo (`attributionLogo: false`); the footer on every page carries the attribution notice and a link to tradingview.com instead, as the license allows.
- **Clicks on dots:** markers are not natively clickable. We handle chart clicks with `subscribeClick`, find the nearest marker on the clicked date, and render our own popover in HTML.

### 2.6 Attributions shown in the footer
- "Price data: Yahoo Finance"
- "Filings and fundamentals: SEC EDGAR"
- "News: Finnhub"
- "Charts by TradingView Lightweight Charts™, © TradingView, Inc." (linked to tradingview.com)
- "Symbol directory: Nasdaq Trader"
- The Kenneth R. French Data Library is credited where its data is used instead: in the Fama-French card (§6.7) and on `/about`.
- Disclaimer: *"For informational and educational purposes only. Not investment advice. Data may be delayed, incomplete or inaccurate."*

### 2.7 Before monetizing (checklist, not v1)
1. Replace Yahoo with a licensed price provider: implement `PriceProvider` and re-backfill.
2. Replace Finnhub free with a commercial plan or another news provider.
3. Move Vercel from Hobby (non-commercial) to Pro, about $20/month.
4. Remove the password gate and allow indexing.
5. Have a lawyer review the disclaimer.
6. Check that the Kenneth R. French Data Library's terms (§2.8) still allow our use.

### 2.8 Factor returns: Kenneth R. French Data Library
- **File:** "Fama/French 5 Factors (2x3) [Daily]", a zipped CSV of 1 MB with every day since 1963, in percent. Free, no key. A month is added at a time, some five weeks after it ends (on 2026-12-29 the file ran to 2026-10-30), and past days can be revised.
- **Terms** (the library's page, read 2026-12-29): others may use the data "as academics would, to produce summary statistics, charts, and figures"; "we do not allow redistribution of the data in any form"; the permission may be withdrawn. So we publish only our regression results (§6.7). The returns themselves stay in `factor_returns`, which `web_ro` cannot read, and never enter this public repo: test files hold invented figures.
- **Implementation:** `jobs/providers/french.py`, behind the `FactorProvider` interface, called by `python -m jobs.scores` once a week. Each run replaces the last 5 years of `factor_returns` (migration 0042). A failed download, a file in another shape, or one that ends before the stored days leaves the table alone; every other model still runs, and the job log has a warning. `jobs.health` warns when the newest day is over 120 days old. If the permission is withdrawn: empty the table and run the job with `--no-fetch`; the card then says the figures are not available.

---

## 3. Database schema (Postgres on Neon)

**Conventions:**
- All timestamps are `timestamptz`, stored in UTC.
- A **session date** (`date`) is a US trading day in America/New_York.
- `security_id` is our own permanent ID. Tickers can change; IDs never do.
- Migrations are numbered SQL files in `db/migrations/`, applied by `jobs.migrate` and tracked in `schema_migrations`.
- **Roles:**
  - The website connects with a **read-only role** (`web_ro`), which enforces "the website only reads".
    It reads market data, blog posts and Lifestyle items, never people's data (accounts, votes,
    invitations, watchlists, reports, payments, rate limits; migration 0039). A new table is closed to
    it until its migration grants SELECT.
  - The jobs connect with the `jobs_rw` role.

### 3.1 Universe

```sql
securities (
  security_id      serial PRIMARY KEY,
  ticker           text NOT NULL UNIQUE,      -- current ticker, our format: 'BRK.B'
  name             text NOT NULL,
  exchange         text NOT NULL DEFAULT 'NYSE' CHECK (exchange IN ('NYSE','Nasdaq')),
  cik              integer,                   -- NULL if unmapped (logged)
  sic_code         smallint,
  sector           text,                      -- from sic_sectors mapping
  is_foreign_filer boolean NOT NULL DEFAULT false,
  is_multi_class   boolean NOT NULL DEFAULT false,  -- CIK shared by >1 of our tickers
  is_active        boolean NOT NULL DEFAULT true,
  first_listed_seen date NOT NULL,            -- first day seen in directory
  delisted_on      date,                      -- set when it disappears; row never deleted
  updated_at       timestamptz NOT NULL DEFAULT now()
)

ticker_history (security_id, ticker, valid_from date, valid_to date NULL,
                PRIMARY KEY (security_id, valid_from))

directory_current (act_symbol PK, security_name, exchange, cqs_symbol, etf, test_issue,
                   classification text, exclusion_reason text NULL, seen_on date)

directory_changes (change_id bigserial PK, change_date date, act_symbol text,
                   change_type text CHECK (change_type IN ('added','removed','renamed','name_changed','reclassified','moved')),
                   detail jsonb)

universe_overrides (act_symbol PK, action text CHECK (action IN ('include','exclude')), reason text)

sic_sectors (sic_from smallint, sic_to smallint, sector text, PRIMARY KEY (sic_from, sic_to))
```

**Renames:** when a ticker disappears and a new one appears on the same day with the same CIK, it is treated as a rename. `securities.ticker` is updated and a `ticker_history` row is added. Anything ambiguous is logged as a delisting plus a new listing, and a manual override can merge them later.

### 3.2 Prices

```sql
daily_prices (
  security_id integer REFERENCES securities,
  session_date date,
  open real, high real, low real, close real,   -- split-adjusted as delivered
  volume bigint,
  PRIMARY KEY (security_id, session_date)
)  -- retained: last 5 years + 30 days

weekly_prices (security_id, week_end date,          -- last session of the ISO week
               open real, high real, low real, close real, volume bigint,
               PRIMARY KEY (security_id, week_end))  -- only for dates older than the daily window

corporate_actions (security_id, ex_date date, action text CHECK (action IN ('split','dividend')),
                   value double precision,          -- split ratio (e.g. 2.0) or cash per share
                   PRIMARY KEY (security_id, ex_date, action))

benchmark_prices (symbol text, session_date date, close double precision,
                  PRIMARY KEY (symbol, session_date))   -- '^GSPC'

price_fetch_status (security_id PK, last_success_session date, last_attempt_at timestamptz,
                    consecutive_failures smallint DEFAULT 0, last_error text,
                    needs_full_refetch boolean DEFAULT true)
```

Prices use `real` (float4, about 7 significant digits). That is enough for display and analytics, and halves the storage. At BRK.A's price level the rounding is about $0.06, which is acceptable.

### 3.3 SEC

```sql
filings (
  accession_no   text PRIMARY KEY,              -- '0000021344-26-000012'
  cik            integer NOT NULL,              -- joins to securities.cik (all share classes)
  form_type      text NOT NULL,
  is_amendment   boolean NOT NULL,
  accepted_at    timestamptz NOT NULL,          -- acceptanceDateTime
  report_date    date,
  items          text[],                        -- 8-K item numbers
  is_earnings    boolean NOT NULL DEFAULT false,
  title          text NOT NULL,                 -- generated, e.g. '8-K — Results of Operations (Item 2.02)'
  url            text NOT NULL,                 -- primary document on sec.gov
  session_date   date NOT NULL,                 -- trading session it is plotted on (§6.1)
  added_at       timestamptz DEFAULT now()      -- when it reached us (§5.11); null before migration 0037
)  -- retained: last 10 years

fundamental_facts (
  cik integer, concept text,                    -- 'shares_outstanding' | 'eps_diluted' | 'eps_basic'
                                                -- | from M9, the concepts of §6.4 ('revenue', 'total_assets', …)
  tag text,                                     -- M9: the XBRL tag ('us-gaap:Revenues'); the migration fills it
                                                --   in for existing rows ('us-gaap:EarningsPerShareDiluted', …)
  period_start date NULL, period_end date, value double precision, unit text,
  form text, fiscal_period text, filed date, accession_no text,
  PRIMARY KEY (cik, concept, tag, period_start, period_end, accession_no)
)

financial_statements (                          -- M9, rebuilt by the financials job
  cik          integer NOT NULL,
  period_kind  text NOT NULL CHECK (period_kind IN ('FY','TTM')),
  period_start date NULL,                       -- FY: start of the fiscal year; TTM: start of its first quarter
  period_end   date NOT NULL,
  fiscal_year  smallint NOT NULL,               -- the label year: FY2025
  items        jsonb NOT NULL,                  -- concept → value (USD; shares as a count)
  sources      jsonb NOT NULL,                  -- concept → {tag, accession_no, filed, derived}
  built_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cik, period_kind, period_end)
)
```

### 3.4 News

```sql
news_articles (
  article_id   bigserial PRIMARY KEY,
  security_id  integer REFERENCES securities,
  provider     text NOT NULL,                   -- 'finnhub'
  provider_id  text,
  published_at timestamptz NOT NULL,
  headline     text NOT NULL,
  source       text NOT NULL,
  url          text NOT NULL,
  session_date date NOT NULL,
  UNIQUE (security_id, url)
)  -- no body/summary column, by design; retained 3 years

news_fetch_status (security_id PK, backfilled_from date, fetched_through date, last_attempt_at timestamptz)
```

### 3.5 Derived data, picks and operations

```sql
key_stats (
  security_id PK, as_of_session date,
  last_close real, change_1d real,
  market_cap double precision NULL, pe_ttm real NULL, eps_ttm real NULL,
  shares_outstanding bigint NULL, shares_as_of date NULL,
  latest_volume bigint, avg_volume_3m bigint,
  high_52w real, low_52w real,
  fundamentals_status text,  -- 'ok'|'foreign_filer'|'multi_class'|'missing'|'stale'|'negative_eps'
  fundamentals_source text   -- 'sec' | 'yahoo' (the fallback in §6.2)
)

provider_fundamentals (       -- the price provider's market cap and EPS, for the §6.2 fallback
  security_id PK, provider text, fetched_at timestamptz,
  price real, market_cap double precision, eps_ttm real,
  sector text, industry text,  -- the provider's own classification (§5.3)
  error text
)

analytics_latest (security_id PK, as_of_session date, metrics jsonb, series jsonb)
stock_scores (security_id PK, as_of_session date, scores jsonb, updated_at timestamptz,  -- §6.7, weekly
              swings, strength, strength_score, bankruptcy_zone, pe_percentile, momentum)  -- copied from scores by Postgres (0041), for the screener (§5.15)
factor_returns (session_date PK, market, size, value, profitability, investment, cash)  -- §2.8, migration 0042; jobs only: never republished
bot_models (name PK, horizon smallint, trained_on date, as_of date, params jsonb,  -- §5.11, weekly,
            backtest jsonb, updated_at timestamptz)  -- migration 0029; jobs only
insider_filings (accession_no PK, cik int, accepted_at timestamptz, document text,     -- §6.8, migration 0027
                 fetched_at timestamptz, error text)  -- Form 4s listed by `sec`, read by `insiders`
insider_trades (accession_no FK → insider_filings ON DELETE CASCADE, seq smallint, cik int, owner_name text,
                owner_role text, trade_date date, code char(1) CHECK IN ('P','S'), shares, price, shares_after,
                planned bool, after_exercise bool, PRIMARY KEY (accession_no, seq))  -- web_ro may SELECT
sector_index (sector text, session_date date, level double precision, n_constituents smallint,
              PRIMARY KEY (sector, session_date))
market_breadth (session_date date PK, stocks, n50, above50, n200, above200, n_hl, new_highs,  -- §6.9,
                new_lows, advancers, decliners, unchanged)  -- all integer; migration 0028; web_ro may SELECT

stock_of_the_day (
  pick_date   date PRIMARY KEY,                 -- UTC date
  security_id integer NOT NULL REFERENCES securities,
  method      text CHECK (method IN ('random','fallback_hash','manual')),
  created_at  timestamptz DEFAULT now()
)

stock_summaries (                              -- M10, §6.5
  security_id integer REFERENCES securities, written_on date,   -- UTC date; PK (both)
  as_of_session date,                           -- the last price session it knew
  tagline text,                                 -- unused: written until 23 Dec 2026 (0031)
  business text, recent text,                   -- the two paragraphs
  model text, inputs jsonb,                     -- what it was written from (headline ids, 10-K)
  input_tokens integer, output_tokens integer, created_at timestamptz
)

job_runs (run_id bigserial PK, job text, started_at timestamptz, finished_at timestamptz,
          status text CHECK (status IN ('running','success','partial','failed')),
          stats jsonb, error text)
```

### 3.6 Storage budget (Neon Launch plan, budget 6 GB)

| Table | Estimate |
|---|---|
| `daily_prices` (about 2,300 stocks × 5 years, including index) | ~260 MB (measured: 177 MB for 1,841 stocks) |
| `weekly_prices` (older history) | ~100 MB (measured: 146 MB) |
| `filings` (10 years) | ~100 MB (measured: 150 MB) |
| `news_articles` (3 years, capped) | ~150 MB (measured: 130 MB with 360 of 1,841 stocks backfilled; ~500–700 MB once all are) |
| `analytics_latest` + `sector_index` | ~20 MB (measured on a synthetic 2,500-stock universe: 16 MB + 1.7 MB) |
| `fundamental_facts` with the §6.4 concepts (M9) | ~150–400 MB (measured: 349 MB) |
| `financial_statements` (M9) | ~10 MB |
| Everything else | <50 MB |
| **Total** | **~1 GB after M9; ~1.5–2 GB once the news backfill completes** |

Measured: 677 MB before M9 (15 Dec 2026); 993 MB after the M9 facts download (16 Dec 2026). That night hit the free plan's 1 GB cap (the news, stats and financials steps failed with "project size limit exceeded"), and the project moved to Neon's Launch plan, which bills storage per GB-month instead of capping it (§1, goal 6). The nightly health check warns at 80% of the budget, `DB_STORAGE_LIMIT_MB` in `jobs/prices/health.py`: 6 GB, so the warning fires at 4.8 GB.

The table above is for the NYSE alone (1,841 stocks), which took 1.5 GB on 23 Dec 2026. With Nasdaq's 3,150 or so companies the estimate is 4 to 4.5 GB: at $0.35 per GB-month, about $1 more a month, plus the compute of a longer nightly run.

---

## 4. Scheduled jobs and timing

All jobs are Python modules in `jobs/`, run as `uv run python -m jobs.<name>`. Every run writes a `job_runs` row.

**Scheduling:**
- In production, jobs run on **GitHub Actions**. One `nightly` workflow runs the steps in sequence: a step starts only after the previous one finishes, rather than each waiting for its own clock time.
- A separate `pick-guard` workflow runs just after midnight.
- Both workflows share the concurrency group `data-jobs`, so two runs never overlap.
- `python -m jobs.nightly` runs the steps below in order, each as its own process with its own `job_runs` row. A failed step does not stop the rest, since the pick and the revalidation must happen whatever else broke. The run fails at the end if any step failed. It writes a table of the steps and their `job_runs` rows to the workflow summary, with partial runs listed above it.
- The workflows are `nightly.yml`, `pick-guard.yml` and `weekly.yml`. Setup and secrets are in `docs/DEPLOY.md`.

| Time (UTC) | Workflow / step | What it does |
|---|---|---|
| 22:30 | `nightly` → `universe` | Downloads `otherlisted.txt` and `nasdaqlisted.txt`, classifies rows and diffs against `directory_current`. Logs changes, adds new securities (at most 800 a night, §2.1) and marks missing ones inactive (`delisted_on`). Refreshes CIKs from SEC. |
| ~23:00 | `nightly` → `prices` | See §4.1. |
| after prices | `nightly` → `pick` | Writes tomorrow's (UTC) `stock_of_the_day` row if it is missing. If **today's** row is missing (the run was late), it first writes today's row using the fallback hash, so the stored pick matches what the site displayed. It runs before the slow news step, so the row is stored well before midnight, and the news backfill (featured stocks first) fetches the new pick's headlines the same night. Eligibility depends only on prices. |
| after pick | `nightly` → `votes` | Scores the up-or-down votes (§5.11) of each pick whose week, or 90 days, are over: writes a `pick_results` row per horizon. Then awards the XP those scores and the streaks earn (`xp_events`) and updates `player_stats`. |
| after votes | `nightly` → `sec` | Fetches submissions for every active CIK (~17 min for 5,000 at 5 requests/s) and writes the new or changed filings. Fetches companyfacts only for CIKs with a new 10-K, 10-Q, 20-F or 40-F. Refreshes SIC and the foreign-filer flag. Lists the Form 4s of the last 365 days in `insider_filings` (§6.8). |
| after sec | `nightly` → `insiders` | Reads pending Form 4s, newest first, for up to 30 minutes (§6.8), and deletes those older than 400 days. The first backfill takes a few weeks. |
| after insiders | `nightly` → `news` | Fetches Finnhub news for every active stock from `fetched_through − 2 days` to today (~100 min for 5,000 stocks at 50/min). Spends the rest of its 150 minutes on the 1-year backfill, about 200 stocks per night, prioritizing the next featured picks. |
| after news | `nightly` → `stats` + `financials` + `analytics` | Recomputes `key_stats`, `financial_statements` (M9), `sector_index` and `analytics_latest` for all active stocks. |
| after analytics | `nightly` → `summary` | Writes the company summary (§6.5) for tomorrow's pick, and today's if it has none: one Claude request each. Does nothing without `ANTHROPIC_API_KEY`. |
| after summary | `nightly` → `revalidate` + `health` | Asks Vercel to rebuild cached pages and runs the health checks (§4.3). |
| 00:07 | `pick-guard` | Makes sure today's row exists, writing it with the fallback hash if not. This guards against the scheduler skipping or delaying the nightly run. Then runs `summary`, which writes a summary only if today's pick has none, and `bots`, the robot players' votes on today's pick (§5.11). |
| Sunday 03:00 | `weekly` → `compact` | Rolls daily rows older than 5 years + 30 days into `weekly_prices`, then deletes them. Prunes news older than 3 years and filings older than 10 years. |
| after compact | `weekly` → `scores` + `revalidate` | Downloads the latest factor returns (§2.8) and recomputes `stock_scores` (§6.7) for all active stocks, then asks Vercel to rebuild cached pages. Then the blog draft (§5.7). |
| manual | `backfill` | One-time price backfill, resumable (§4.1). |

### 4.1 Prices: backfill and nightly
- **Interface:** `PriceProvider` with these methods:
  - `fetch_history(symbols, start, end) -> DataFrame[symbol, date, open, high, low, close, volume]`
  - `fetch_actions(symbols) -> DataFrame[symbol, ex_date, action, value]`
  - `fetch_sessions(symbols, days)`: stand-in bars of a few recent sessions, from another source than the daily history

  `YahooPriceProvider` is the only implementation that imports `yfinance`.
- **Backfill:**
  - Batches of 50 symbols per `yf.download` call, with a 5–10 second random pause between batches.
  - Order: stocks with `needs_full_refetch = true` first.
  - Resumable: progress lives in `price_fetch_status`, so it can stop at any point and continue.
  - Recommendation: run it **from your own computer**, because home IP addresses are rarely blocked by Yahoo. Run it against the local database, then copy to Neon with `pg_dump`/`pg_restore` in M8.
  - Old history is written straight to `weekly_prices`; it never passes through `daily_prices`, which would leave millions of dead rows (measured: 1.9 GB before the fix, 343 MB after).
  - Bars for a session that is still trading (before 17:00 New York time) are never stored.
- **Nightly:**
  1. Retry last night's failed stocks first.
  2. Fetch every active stock from `last_success_session − 5 sessions` to today, upserting rows. Re-fetching a few days corrects late revisions.
  3. Fetch actions. A split with an `ex_date` later than any split we already have sets `needs_full_refetch`, and that stock's full history is re-downloaded in the same run.
  4. Fetch `^GSPC`.
  5. At most 1,000 full histories per run (`MAX_FULL_PER_NIGHT`): room for a night's new listings and any splits.
  6. Rebuild sessions the daily history lacks (`fill_gaps`). Yahoo sometimes sends a finished session's row with empty prices, for almost every stock and for a day or more (17, 18 and 22 December 2026).
     - The last 3 finished sessions are checked. They come from the regular NYSE calendar in `jobs/sessions.py` (the same holidays as `web/lib/voteDates.ts`), because `^GSPC` can lack the day too. If `^GSPC` has no hourly prices either, the market was closed that day (a one-off closing).
     - A session is rebuilt when more than 1% of the stocks that answered lack it, for the stocks with a price in the 10 days before.
     - One request per stock for its hourly prices. The open is the first hour's; the high, low and close come from the hours, replaced by the official figures sent with them: all of them for the latest session, and the close of the session before it. Yahoo may still revise these slightly the next morning. Without them the close can be a few cents off, and the volume is too low (hourly volumes leave out the auctions: 40–75% of the day's).
     - A close more than 40% away from the previous one is left out: a split, or bad data.
     - It stops after 60 minutes, or after three batches without an answer.
     - The bars are stored like any other. The next nights fetch the same days again (step 2), and the official figures replace them.
     - The run prints, and keeps in `job_runs.stats.rebuilt`, how many stocks were rebuilt for each session.
  - Splits and dividends are read from a row even when its prices are empty.
  - Each batch is written at once, not stock by stock. After three batches in a row without a single answer the provider counts as down: the run stops asking, and the stocks left are fetched the next night.
- **Retries:** 3 attempts per batch, waiting 2 s, 8 s, then 32 s, plus random jitter. A batch that still fails is split into single stocks. Each stock that still fails is recorded in `price_fetch_status.last_error`, with `consecutive_failures` increased by one.

### 4.2 Stock of the day: algorithm
- **Eligible on date D:**
  - `is_active`
  - The first stored price is on or before D − 365 days
  - At least 252 sessions of price history
  - A price within the last 5 sessions, so the stock isn't halted or stale
  - A last close of at least $2 (sub-$2 is a minimum-bid-price delisting signal)
  - Median daily dollar volume (close × volume) of at least $250,000 over the last 20 sessions, so near-dead and thinly traded stocks — the ones most at risk of delisting — aren't picked (added 27 Dec 2026)
  - Not featured on any date in [D − 365, D − 1]
  - No minimum market cap, so small companies can still be picked; the price and liquidity floors above, not company size, are what keep delisting-risk names out (no market cap minimum decided 23 Dec 2026, when Nasdaq was added). A delisted stock keeps its row and history (`is_active = false`); it is only excluded from being picked.
  - Only sessions before D count (D's own session has not closed when D starts in UTC).
  - The rules live in one SQL function, `pick_eligible(d)`, called by both the job and the website, so their fallback picks can't disagree.
- **Random pick (job):**
  - Seed = the first 8 bytes of `sha256("pick:" + D)`, read as an unsigned 64-bit integer.
  - Run `numpy.random.default_rng(seed).choice(...)` over the eligible stocks, sorted by `security_id`.
  - Same database + same date = same pick, so picks are reproducible and testable.
- **Fallback hash (website and job, identical):**
  - `h = first 8 bytes of sha256("fallback:" + D)`, read as an unsigned 64-bit integer.
  - Index = `h mod N`, where N is the number of eligible stocks, sorted by `security_id`.
  - Implemented in both Python and TypeScript. Both are tested against the same file of test vectors, `shared/fallback_vectors.json`.
- **Commands:** `python -m jobs.pick` (the nightly step) and `python -m jobs.pick --guard` (`pick-guard`: today's row only). Existing rows, including manual ones, are never changed.
- **Known gap:** if a nightly run is so late that the prices of the previous session arrive after midnight, one stock can cross an eligibility threshold between what the website showed and what the guard stores. The stored row then wins from that moment on.

### 4.3 Health checks and alerts
- **Price coverage:**
  - The last market session is the latest `^GSPC` date.
  - Warn when `^GSPC` itself lacks the last finished session of the regular calendar: everything may then be a session old.
  - Fail if fewer than 95% of active stocks have a price for that session.
  - Warn below 99%.
- **Sanity:**
  - No negative prices.
  - `high ≥ max(open, close)` and `low ≤ min(open, close)`.
  - No day-over-day move above 80% without a split.
  - Violations are logged, and the job fails if more than 20 stocks, or 1% of them if that is more, are affected.
- **Picks:** today's and tomorrow's `stock_of_the_day` rows exist.
- **Website role:** `web_ro` can read every table except the private ones (`PRIVATE_TABLES` in `jobs/health.py`) and write none, checked with `has_table_privilege`. A table that is neither readable nor listed fails too, so a new one is always sorted.
- These run in `python -m jobs.health`, the last nightly step. The price checks there replace the ones in `prices nightly`, which the runner starts with `--no-health`.
- **Storage:** database size below 80% of the storage budget (4.8 GB of 6 GB, §3.6).
- **Alerts:**
  - Any failed step fails the workflow.
  - GitHub emails the account that last edited the workflow's schedule.
  - `partial` runs (some stocks failed) succeed, but are listed in the workflow summary.
- **Known risk:** GitHub disables scheduled workflows after 60 days without repository activity, and emails a warning first. Any commit resets the clock.

---

## 5. Pages and components

**How it is built (Next.js App Router):**
- Pages are rendered on the server. Vercel caches them, and the nightly job triggers a rebuild through a secret revalidation endpoint, so visitors get fast pages with data no older than the last job.
- A fallback timer also refreshes cached pages every hour.
- `/stock/[ticker]` declares an empty `generateStaticParams`. Nothing is built ahead, but without it Next.js renders the dynamic route on every request and ignores `revalidate`.
- **Revalidation endpoint:** `POST /api/revalidate` with `Authorization: Bearer <REVALIDATE_SECRET>`. It is not behind the password, since it has its own secret, and it refuses any secret shorter than 16 characters. It calls `revalidatePath("/", "layout")`. `python -m jobs.revalidate` calls it, using `SITE_URL`.
- The website reads market data only through `web/lib/db.ts`, with the read-only role. Its one write path is the account tables (§5.6, including votes, private leaderboards, watchlists and streamers' pictures), through `web/lib/accountsDb.ts` and the `web_app` role.
- With accounts on, `/stock/[ticker]` is rendered per request (who may see it depends on the visitor), so the page cache and revalidation no longer apply to it.

### 5.1 Access control
- **Middleware** (code that runs before every request) redirects to `/login` unless a valid session cookie is present.
- **Login:** `/login` checks `SITE_PASSWORD` and sets an HttpOnly cookie, signed with `SESSION_SECRET` and valid for 30 days. At most 10 tries every ten minutes per IP address, right or wrong (`site` in the rate limits, §5.6); past that even the right password is refused until the ten minutes are over.
- **No indexing:** `robots.txt` disallows everything, and every page sends an `X-Robots-Tag: noindex` header (until `PUBLIC_SITE=1`, §5.8).
- **What browsers refuse** (`web/lib/securityHeaders.ts`, set on every answer by `next.config.ts`): a Content-Security-Policy, so no other site can show our pages in a frame, and scripts and requests stay on our own address (plus Sentry's when a DSN is set, and Neon Auth's, to ask for an emailed code, §5.6; pictures may come from any https address, for the Lifestyle covers); forms lead only to us and Stripe; no camera, microphone or location; and the older `X-Frame-Options`, `X-Content-Type-Options` and `Referrer-Policy`. A new outside script, request or form target needs its address added there: `e2e/browser-protections.spec.ts` fails on anything refused.
- **Usage analytics:** Vercel Web Analytics (`@vercel/analytics`, the `<Analytics />` component in the root layout) counts page views, visitors, referrers, countries and devices, with no cookies. The numbers are on the Vercel project's Analytics tab, which is turned on there; `/admin` (§5.6) covers accounts and data health, not traffic. The counter skips the password, so the login page and the open Lifestyle pages (§5.10) are counted for everyone: the middleware lets through the project's own four addresses (`/<id>/script.js`, `view`, `event`, `session`), which Vercel sets at build time in `NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG` (`web/lib/visitCounter.ts`), and the older `/_vercel/*`. With one shared password, it counts browsers, not people.

### 5.2 Routes

| Route | Content |
|---|---|
| `/` | The stock of the day: the `StockPage` layout with a "Stock of the day — 14 Dec 2026" banner. Reads today's UTC row, or falls back to the hash. Rendered per request (with `/past-picks`), since the pick changes at midnight UTC. |
| `/stock/[ticker]` | `StockPage` for any stock. Tickers are case-insensitive and redirect to the canonical uppercase form. Old tickers from `ticker_history` redirect to the current one. Unknown tickers show a 404 page with search. |
| `/past-picks` | A list of past picks with date, ticker, name and the return since the pick date. |
| `/watchlist` | Members: the watchlist and the comparator (§5.12). |
| `/screener` | Members: every stock, filtered by its figures and scores (§5.15). Not in the demo (404). |
| `/notifications` | Signed-in users: what happened to their calls, XP, invitations and watchlist, with a switch for each kind (§5.11). |
| `/market` | Everyone: market breadth and sector performance (§5.14). Linked from the header. |
| `/about` | Methodology: data sources, how events are placed on the chart, and every analytics formula from §6, including the financial ratios (`/about#ratios`). Doubles as portfolio documentation. |
| `/lifestyle`, `/lifestyle/[category]` | Curated things to buy, by category, with affiliate links (§5.10). Open without the password. |
| `/delete-account` | How to delete an account, what goes and what is kept (§5.6). Open without the password. |
| `/login` | Password form. |
| `/api/search?q=` | Returns the top 8 matches: the exact ticker, then tickers starting with `q`, then company names containing words that start with `q`. Within each group, active stocks come first, then by average dollar volume. Delisted stocks are included and flagged. Cached for 1 hour. Requires the session cookie (401 otherwise). |

### 5.3 `StockPage` components, top to bottom
1. **`SiteHeader`:** the logo, `SearchBox` (members), account links and the menu, then the tab strip (§5.4).
   - The search box queries `/api/search` 200 ms after you stop typing.
   - Results can be chosen with the keyboard (arrow keys and Enter) and show "Delisted" badges.
2. **`StockHeader`:**
   - Name, ticker, exchange, sector, last close and 1-day change. On phones the name has the full width, and the price stays on the right beside the ticker and the watchlist button, however long the name is.
   - A "Delisted on …" banner when the stock is inactive.
   - No date with the price (on the homepage it would sit under the pick's own date and look like a mismatch): the line above the price chart shows the session.
   - **`SectionMenu`**, under the header and the vote: Chart, Analytics, Financials, Risk, Peers, Insiders, News (without the sections the stock lacks), a thin row that stays at the top of the screen while the page scrolls and marks the section being read with the header tabs' yellow bar. It scrolls sideways on phones like the header's tabs (`useStrip.ts`). The links are plain anchors. Where the page has the vote box, a "Back to vote" button at the row's end appears once the box has scrolled away, until both votes are cast.
3. **`PriceChart`:**
   - A line chart of split-adjusted close.
   - Ranges: 1M, 3M, 6M, YTD, 1Y, 5Y (daily) and Max (weekly: `weekly_prices` plus daily data rolled up to weeks in SQL). On wide screens they sit above the chart; on phones they form one full-width row under it, and the legend says "Spike" for "Volume spike".
   - The ranges and the views are **segmented controls**: a recessed track whose raised thumb slides to the chosen option (no slide with reduced motion; `segmentThumb.ts`), coloured per theme (`--segment-*`; on Miami the chosen label is neon yellow; the leaderboard's tabs look the same). They stay buttons with `aria-pressed` in a labelled group.
   - **Views**, picked with a segmented control next to the ranges (on phones, one button with the current view that opens them as a menu, in the title row); the last pick is kept in the browser (`localStorage`):
     - **Line** (default): the close.
     - **Gain/loss**: a baseline chart, green above the first close of the range and red below it, so the "since" change reads at a glance.
     - **Candles**: open, high, low and close per session (per week on Max). Green when the close is above the open, red otherwise. The readout stays the same as the other views (close, date, volume) so the chart does not move down. Event dots sit above the wick.
     - Green and red only show price moves here; they are not a judgement (§1).
   - Markers:
     - **Yellow** for filings and **red** for news, grouped per session date and color. A count is shown when more than one event shares a dot.
     - On the Max range, events are grouped per week.
     - Same-color dots that would overlap on screen at the current zoom merge into one dot; its count and popover cover every event behind it, and the popover heading shows the date range. A dot joins a group only if it is close to the group's center, not merely to its last dot. Otherwise a stock with news every day would chain a whole year into one dot. A merged dot covers a few sessions at most, and merged dots never overlap.
     - Red and yellow on the same day sit stacked, yellow above.
   - **`EventPopover`:**
     - Lists each event's title, date and time (in New York time, labelled "ET"), source and an external link that opens in a new tab.
     - On screens narrower than 640 px it becomes a bottom sheet, a panel that slides up from the bottom.
   - Red dots exist only within the news history window, about 1 year back plus forward accumulation (Finnhub's free history is about 360 days, moving forward daily).
   - **Volume:** grey semi-transparent bars along the bottom of the chart, on their own hidden scale; volume spikes (§6.3 metric 5) are orange and less transparent. The readout above the chart adds the volume of the hovered session.
   - Below the chart there is only the legend (SEC filing, News, Volume, Volume spike), to keep the page simple: no notes on the news window or the price adjustment, and no data table.
4. **`StockSummary`** (M10, §6.5): "At a glance", in two columns on desktop and stacked on phones: "What it does" (one or two sentences) and "Lately" (two or three bullet points, one per stored line). Text at 0.9rem, like the rest of the page's secondary text.
   - A note under them says it was written by AI (Claude), on which date, from what, with prices to which session, and that it may contain mistakes and is not investment advice.
   - Shown only when a summary was written within 30 days of the stock's latest price; in practice the stocks that were picked recently. Otherwise the section is absent.
5. **`KeyStats`:** a grid of market cap, P/E (TTM), latest volume, average volume (3 months), 52-week high and low, and two sector cells side by side:
   - "Sector (SEC)": our sector, from the SEC industry code, with "SIC 7389 · Services-Business Services, NEC" under it. The sector index and the sector medians use this one.
   - "Sector (Yahoo)": Yahoo Finance's sector, with its industry under it (V: "Financial Services · Credit Services"). Yahoo's classification is Morningstar's: close to GICS, which is licensed and in none of our sources, but not GICS. Shown for comparison only.
   - "n/a", "n/m" or "stale" values carry a tooltip explaining why.
6. **`AnalyticsSection`:** cards for metrics 1–5 and 8 ("Where the price sits", a wide card before the ratios) (§6.3), each with its number, a small chart where useful, and a "How is this calculated?" link to `/about#<metric>`.
   - From M9 it ends with the **`FinancialRatios`** subsection (§6.4): ratio tables over 4 fiscal years with the sector median, the DuPont and leverage cards, and "Show the numbers".
7. **`Correlations`** ("Stocks that move alike", metric 7, §6.3), below the analytics section: two rows, "All daily moves" and "With the market taken out", each with "Moves most like <ticker>" and "Moves most against <ticker>" side by side (stacked on phones). Each list has up to 10 stocks: ticker linking to its page, company name, a bar for |ρ| and ρ. When every stock in an "against" list has ρ ≥ 0, a line says so ("No stock moved against KO: these are the least related").
8. **`InsiderTrades`** ("Insider trades", §6.8), for every reader: one sentence on the last 12 months' open-market purchases and sales by insiders, then a table (date, insider and role, Bought/Sold with "Planned" and "After option exercise" tags, shares, price, value, a link to the Form 4 on EDGAR), 8 rows then "Show more (N)". Foreign filers and stocks without a CIK get one line instead.
9. **`EventLinks`:** every event that can appear on the chart, newest first.
   - Filings and headlines about the company come first. Finnhub also lists headlines about rivals, market reports and round-ups for a ticker: those that do not name the company, or are a list or a market report naming it among others (`aboutCompany` in `web/lib/relevance.ts`), are folded under a last row, "Related coverage (N)". No filters. The chart's red dots still show every headline.
   - Events are grouped by calendar year, each under a header with its count that folds and unfolds it. The newest year is open; the years after it open too while fewer than 15 rows show (early January). Older years start folded.
   - A year shows its first 15 rows, then a "Show more (N)" link that reveals the rest of that year.
   - Each row shows date, type (News or the form name), title, source and link.
   - This list is also the accessible alternative to the dots, for keyboard and screen-reader users.
10. **`SiteFooter`:** the attributions and disclaimer from §2.6.

### 5.4 Design
- **Logo** ("candle sunrise"): red candlesticks rising toward a yellow sun on the horizon, next to the wordmark "stockaday." in heavy italic, the "a" between "stock" and "day" in the logo's red and the full stop in its yellow (`Logo` in `web/components/LogoMark.tsx`). It sits at the top left and links to today's stock (`/`), filling most of the bar's height: the mark 44 px, the wordmark 34 px, shrinking with the screen under 384 and 416 px (to 32 and 22 px at 320) so a visitor's Register button still fits beside it, even where the device's font is wide. Page titles and text keep the name "Stock A Day". Its colours follow the theme (`--logo-red`, `--logo-yellow`; deeper on Light, with a soft glow on Miami). The browser-tab icon (`app/icon.svg`, `favicon.ico`) and the home-screen icon (`apple-icon.png`, on anthracite) use the same drawing.
- **Header** (`web/components/SiteHeader.tsx`): a bar with the logo on the left and, on the right, the search box (members; on screens of 760 px or less a magnifier opens it on its own row under the bar), "Unlock every stock" (signed-in non-members; "Unlock" on phones) or Register and Log in (visitors; at 480 px or less only Register, as Log in heads the menu), the bell (signed-in users; it counts the new notifications, §5.11) and a menu button. The menu opens a panel under the bar: Account, or Log in and Register; Admin (admins); Membership (non-members); About; and the colour themes. Escape, a click outside, a link or a new page closes it. Under the bar, the **tab strip** (`HeaderTabs.tsx`, rules in `web/lib/tabs.ts`): Today, Leaderboard (accounts on), Lifestyle (not on the demo), Market, Screener (members, not on the demo), Watchlist (members), Blog (not on the demo) and Archive (`/past-picks`, members), in that order. It is one row that scrolls sideways when the tabs don't fit, never the page, fading at the edge that has more; the current page's tab is bold with a yellow bar under it and is scrolled into view. A tab is current on its page and the pages under it; player profiles are under Leaderboard; stock pages have none.
- A clean, neutral layout with three colour themes, picked in the header's menu and kept in the browser (`localStorage`): **Dark** (the default for everyone), **Light**, and **Miami** (the dark theme's own page, header and hairline colours, which it inherits, with neon red headings and price line and neon yellow links and accents, brighter cousins of midnight cherry #430107 and amber yellow #FECD00). Every text and chart colour keeps at least 4.5:1 contrast on its theme's surfaces.
- **Fonts** (`web/app/layout.tsx`): Manrope for all text (body 500, headings 700, the company name
  800) and Geist Mono 600 for ticker symbols shown as labels (stock header, search results, Archive,
  Watchlist, correlations, a profile's votes); a ticker inside a sentence stays in Manrope. The
  wordmark keeps the device's own heavy italic, as Manrope has no italic. Both fonts come from
  `next/font`, which downloads them at build time and serves them from the site itself, so visitors
  never contact Google; only the latin files are preloaded (about 48 KB in all).
- **Open layout, few boxes.** Every page is a run of open sections (`.open-section`): no box,
  a hairline and space above each, a 1.25rem bold title. Inside Analytics and Risk and outlook the
  blocks are open too, in two columns on wide screens, each under a fainter hairline; sections side
  by side on other pages use `.open-grid`. Boxes (`.card`) are kept for what must stand out: the vote
  and its results, the members' paywall, the sponsored card and the leaderboard's invitation to
  register. Lists (articles, streaming channels, the admin's items) are rows between hairlines.
  Inside an open section anything that must match the background (the canvas chart, rings around
  chart dots, the pinned columns of the ratio, sector and comparator tables) uses `--surface-0`;
  inputs, notices, formulas, tooltips and menus use the raised `--surface-1`.
- **Page titles** (`.page-title`, with `.page-intro` under it) are the same on every page, and every
  page starts at the same left edge, under the logo; long text keeps a readable width (about 70 to
  75 characters). Only the log in, register, password reset and preview password forms are centred.
- **Corner radii:** 8 px for buttons, inputs and other controls (`--radius-control`), 12 px for
  boxes (`--radius`) except the vote box (4 px), pills only for statuses and filters.
- **Buttons** (`.btn` in `globals.css`, which the modules compose): every button, and every link that
  looks like one, takes a light tint of its own text colour under the mouse, so it shows on filled
  and outlined buttons in every theme, and shrinks to 97% while pressed. Ordinary transitions take
  120 to 260 ms; longer animations are kept for a vote, its result, an achievement and a new level. Reduced
  motion turns the movement off and keeps the colours.
- **Loading placeholder** (`PageLink.tsx`, `PageLoading.tsx`, shapes in `web/lib/placeholder.ts`):
  after a click on a tab, a stock, a player, an article, a menu link or a search result, the tab's
  underline moves at once, and if the page takes more than 120 ms, grey shapes of it (a stock page, a
  table, cards or text) show under the header until it arrives. They lie over the old page, which
  keeps its height and scroll position, so Back returns to the same place. The analytics charts hold their height before
  they are drawn, for the same reason. It is not Next's
  `loading.tsx`: that answers 200 before the page has run, and a missing stock must answer 404 and a
  signed-out visitor's watchlist must redirect. A first visit shows no placeholder. The leaderboard's
  own tabs keep their fade.
- Readable at a 360 px width.
- Numbers use tabular figures (all digits equal width), in Manrope rather than a monospace font
  (a monospace decimal point reads as a gap), and compact formatting ($312.4B, 12.3M).
- Charts follow the `dataviz` skill conventions.

### 5.5 Public demo
The real site stays private (Yahoo's and Finnhub's free data are for personal use, §2.7). A
public demo shows the product with no licence needed:
- **Same code, second deployment.** A second Vercel project (`demo.stockaday.app`) builds the same
  `web/` with `DEMO_MODE=1` and `WEB_DATABASE_URL` pointing at its own database.
- **Simulated data only.** `python -m jobs.demo` writes 36 fictional companies (six sectors of six,
  CIKs from 990,000,001) to `DEMO_DATABASE_URL`: prices from a market + sector + company model with
  earnings-day jumps and a pull towards earnings × P/E, quarterly dividends, 8-K/10-Q/10-K filings
  (links lead to `/about#demo`), EPS and share facts, FY and TTM statements, a templated "At a
  glance" text, and one pick a day (every stock once per 36 days). It then runs the real `stats`
  (no Yahoo fetch) and `analytics` code on it. No news.
- **Deterministic.** Each day's draws come from that day's date, so each night only adds a day.
  The `Demo` workflow runs it at 23:17 UTC, then revalidates the demo site (`vars.DEMO_SITE_URL`).
- **Guarded.** The job refuses `DATABASE_URL` and any database holding a security below the demo
  CIK range.
- **Demo mode in the website:** no password (the proxy lets everything through, `/login` redirects
  home); no `noindex`, `robots.txt` allows all and lists `/sitemap.xml` (home, past picks, about,
  every stock); a "Demo: simulated data" banner on every page; demo attributions in the footer
  (with the source code link); no Yahoo sector cell; the summary note says the text is templated;
  `/about#demo` explains what is simulated.

### 5.6 Accounts and paid access
Prepared for the public launch; the shared password (§5.1) stays in front until then.
- **Who sees what.** Free visitors, signed in or not, see `/` (the stock of the day), that stock's
  `/stock/<ticker>` page, `/about`, `/pricing` and the sign-in pages. Members see every stock page,
  the search (`/api/search` answers 401 otherwise, and the header hides the box), `/past-picks`,
  `/screener` (§5.15) and `/watchlist` (§5.12). `/pricing` lists what a membership adds.
  Other pages show a paywall with the stock's name and a link to `/pricing`. While sign-ups are closed,
  `/pricing` and every paywall say that memberships are by invitation before a visitor registers, and
  their button is "Join the waiting list"; opening sign-ups in `/admin` brings back the normal offer. No
  email is sent on approval, and no page promises one. The rules are pure
  functions in `web/lib/access.ts`.
- **Member:** a Stripe subscription in `active`, `trialing` or `past_due`; free access granted
  by an admin (`premium_override`); the Streamer plan; or an admin (`ADMIN_EMAILS`, comma-separated).
- **Streamer plan** (`app_users.streamer`, migration 0034): what members have, without paying. An
  admin switches an account to it, never the player, and only a free account (not paying) with a
  linked Twitch or Kick channel (§5.11), which its owner proved by signing in to the platform.
  `setStreamer` (`web/lib/streams.ts`) checks both in the UPDATE itself. Unlinking the last channel
  ends it at once and deletes the streamer's pictures (§5.11), and so does an admin ending it;
  linking one again does not bring it back. `/account` says so to the player.
- **Admin rights need a confirmed email** (`isAdmin` in `web/lib/access.ts`): being on the list is
  not enough, or anyone could register a listed address that has no account yet. An unconfirmed
  one is an ordinary account; the site does not say it is on the list.
- **Logins:** Neon Auth (managed Better Auth; `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`),
  email and password, through `/api/auth/*`. Pages: `/auth/sign-up`, `/auth/sign-in`,
  `/auth/forgot-password`, `/account`. The session's user carries `emailVerified`. Only the endpoints
  our forms call are passed on (`web/app/api/auth/[...path]/route.ts` and `web/lib/neonLimits.ts`): Neon Auth's others
  (organizations, its admin tools, its API reference, changing an email) answer 404.
- **Google sign-in** (off until `GOOGLE_SIGN_IN=1`): "Continue with Google" above the email form on
  `/auth/sign-in` and `/auth/sign-up`; the first use creates the account. Neon Auth runs it, with our
  own Google keys entered in its console, never in this repo or on Vercel (Neon's shared keys are
  for development). It asks for name, email and photo only, and no Google script loads on our pages.
  - The way back is `/auth/google?next=…` (`web/lib/google.ts`): Neon Auth adds a one-time code,
    which the `@neon/auth` middleware, run by that route alone, swaps for the session cookies. The
    code works only with the cookie set before leaving. `next` stays on this site (`safeNextPath`).
  - People are recognised by their Google ID, not their email. When an account with the same email
    exists, Neon Auth joins the two only if that email was confirmed; otherwise it refuses
    (`account_not_linked`), so nobody can register someone else's address and wait for them. The
    sign-in page explains what to do. It writes its own sentence for every error code and never
    shows text from the address.
  - A Google account counts as confirmed. Someone who loses it can set a password with "Forgot your
    password?".
  - Off, `/api/auth/sign-in/social` and `/api/auth/link-social` answer 404.
- **Password reset** (`/auth/forgot-password`, M15): by emailed 6-digit code (Neon Auth email
  OTP, `forget-password`), which works on Neon's shared email service; reset links would need
  custom SMTP. Step one always answers "if an account exists, we sent a code". Then code and new
  password; success lands on `/auth/sign-in?reset=1`.
- **Email verification** (M15): `/account` and the vote box (§5.11) ask for it until it is
  confirmed, by emailed code (`email-verification`, `web/components/VerifyEmail.tsx`). Votes and leaderboard names need it (§5.11), so
  one person cannot play as many. Checkout needs a confirmed email too (admins
  excepted): the button is hidden and `startCheckout` sends the user back to `/account?verify=1`.
  The session cookie caches the user, so an unconfirmed answer is checked again against Neon Auth
  (`emailVerifiedNow`). Sign-up says the user accepts the terms and privacy policy (§5.8).
- **Neon Auth's own limits** (`web/lib/neonLimits.ts`): Neon Auth counts tries by the address that calls it,
  has no setting for it, and ignores any header naming the visitor (measured in December 2026: 5 sign-ins
  and 5 sign-ups every 10 seconds, 3 codes sent and 9 checked a minute). Through our server all visitors
  share that count, so:
  - the browser asks Neon Auth for an emailed code itself (`sendCode` in `web/lib/authClient.ts`, no
    cookies), and is counted alone. When it cannot reach it, the request goes through `/api/auth/*`;
  - every other counted call has a share per visitor (scopes `neon:<call>`) under half of Neon's number, so
    one visitor cannot use it up for the others;
  - when Neon Auth still has no room, our server asks again for up to about 20 seconds instead of refusing.
- **Rate limits** (M15, migration 0013): fixed one-minute windows counted in `rate_limits`, per
  scope and client, where the client is SHA-256 of the IP (`x-real-ip`, else the first
  `x-forwarded-for`, set by Vercel) and `SESSION_SECRET`: no address is stored. Scopes: `auth`
  (`RATE_LIMIT_AUTH`, default 10) for POSTs to Neon Auth's sign-in, sign-up, email-code and
  reset endpoints and the e2e test routes; `neon:<call>` (above; 10 or 60 seconds); `site` (10 every ten minutes) for the password page (§5.1); `search` (`RATE_LIMIT_SEARCH`, default 60) for
  `/api/search`; `vote` (`RATE_LIMIT_VOTE`, default 20) for votes and leaderboard name changes
  (§5.11); `report` (10) for name reports; `block` (30) for blocking players; `board` (`RATE_LIMIT_BOARD`, default 30) for private leaderboard changes; `watch` (`RATE_LIMIT_WATCH`, default 60) for watchlist changes (§5.12). Over the limit: 429 with `Retry-After`, and the forms say "Too many tries".
  Rows older than a day are deleted as requests go. Without `ACCOUNTS_DATABASE_URL` or on a
  database error, nothing is limited. In e2e, localhost is not counted.
- **Our side of a user:** `app_users` (migration 0011), keyed by the Neon Auth user id, created on
  the first visit. `approved` (may subscribe) is set when sign-ups are open
  (`app_settings.signups_open`), the email is in `invites`, or the user is an admin; otherwise the
  account waits on the list. `last_seen_at` is written at most every ten minutes.
- **Billing:** one monthly Stripe price (`STRIPE_PRICE_ID`, label `PLAN_PRICE_LABEL`). "Become a
  member" starts Stripe Checkout (`client_reference_id` and `subscription_data.metadata.user_id`
  = the user id); "Manage billing" opens Stripe's customer portal. `POST /api/stripe/webhook`
  checks the signature (`STRIPE_WEBHOOK_SECRET`), records each event id in `stripe_events` (applied
  once), and maps `checkout.session.completed` and `customer.subscription.created/updated/deleted`
  onto `app_users` (`web/lib/billing.ts`, pure). An event for an older subscription never ends
  access a newer one gives.
- **Admin dashboard** (`/admin`, admins only, 404 for anyone else): counts, reported names (§5.11), the sign-up switch,
  invitations (inviting an existing account approves it), users with search, channel icons, plan,
  renewal, last seen, streamer, approve and free-access toggles, and data health (last run of each job, failures in 7 days,
  latest price session and stored pick). Every server action checks the admin again.
- **Seeing the site as someone else** (`web/lib/preview.ts`): four buttons on `/admin` show an admin
  the site as a guest, a free account that just registered, a paying member or a streamer, starting
  at the homepage. A bar at the bottom of every page (`PreviewBar.tsx`) names the view, switches it
  on the same page, links to `/admin` and stops. It keeps to the middle, clear of a streamer's side
  pictures, and the page's end, the notices and a phone's event sheet leave room for it.
  - The view is a cookie (`sad_view_as`, until the browser closes) read only for a signed-in admin,
    who already has every plan's access: for anyone else it does nothing.
  - `getViewer` then answers as that visitor, so pages, search, paywalls and server actions all
    follow. The admin area alone asks `getRealViewer`, and stays open in every view.
  - The signed-in views keep the admin's own account (name, votes, level, watchlist) and change only
    its plan, in memory: `app_users` is not touched. What the admin does there is real, such as a
    vote. Checkout and the billing portal never open Stripe. As a streamer, the admin can add side
    pictures of their own (§5.11), which show only in that view.
- **One user** (`/admin/users/[id]`, migration 0021): their email, sign-in and leaderboard names,
  type (free, streamer, member with free access, paying, admin), renewal and Stripe customer,
  linked channels, joined and
  last seen, level and XP, votes, private leaderboards and watchlist size. The admin can:
  - set or clear the leaderboard name (the player's own rules), and a custom title (`custom_title`,
    up to 40 characters) shown in place of the level's name on the badge, level card and profile;
  - set a level: an `xp_adjustments` row (one per player, may be negative) puts their XP at the
    start of that level. It sits apart from `xp_events`, so the nightly rebuild keeps it, and it
    counts in `player_xp` and in `xp_ledger` on the day it was set;
  - switch them to the Streamer plan or back, and see and remove a streamer's pictures (§5.11);
  - give or remove free access and approval (a paid plan only ever comes from Stripe);
  - suspend, with an optional reason the player sees, or lift it: the site treats them as a
    visitor (no votes, member pages or account), hides them from the leaderboards and their
    profile, and Neon Auth bans the sign-in;
  - sign them out everywhere: sessions that began before `sessions_revoked_at` count as signed
    out, and Neon Auth ends them;
  - delete the account, after typing its email, as its owner can (below).
  Admins (`ADMIN_EMAILS`) cannot be suspended, signed out or deleted here, and admin status is
  not changed here. The Neon Auth calls run as the signed-in admin, whose Neon Auth role must be
  `admin`; under the e2e fake sign-in they are skipped.
- **Deleting an account** (`web/lib/deleteAccount.ts`): its owner from the bottom of `/account`, or an
  admin. Stripe cancels any subscription at once; then, in one transaction, the `app_users` row goes
  and takes the votes, XP, streaks, achievements, private leaderboards, watchlist, channels,
  pictures, name reports and blocks (made by them or about them) with it, any invitation to that email goes, and Neon Auth removes the sign-in. If Stripe or
  Neon Auth refuses, nothing is deleted here (a subscription already cancelled stays cancelled).
  - The owner types their email to confirm. Neon Auth deletes a sign-in at its owner's request
    (`deleteUser`) only within a day of signing in, so after 23 hours the page asks to log in again
    first and comes back to `/account#delete`. They land on `/delete-account?done=1`, signed out.
  - Admins cannot, nor can an admin previewing the site: it would be their own account.
  - `/api/auth/delete-user` answers 404: it would remove the sign-in and leave the rest.
  - On the account's other devices, Neon Auth's cached cookie still names the user for a few minutes. A
    session without an `app_users` row is therefore checked at Neon Auth before a row is created.
  - **`/delete-account`** tells anyone how, what goes at once and what is kept (billing records at
    Stripe, the database's own history, error reports, emails). App stores ask for such a page, so it
    opens without the site password. Keep it true to the code, with `/privacy`.
- **Sessions in pages.** A page cannot set cookies, and the Neon Auth toolkit throws when Neon Auth
  answers one with new cookies: it has extended the session (about once a day), or the session is
  gone. `getSessionUser` then asks a second time, and treats a session that is gone as a visitor.
- **Refusals in forms.** In the browser the same toolkit throws what Neon Auth refuses (a wrong password,
  an address already taken, a wrong code) instead of returning it. The forms read it through `answer()`
  (`web/lib/authClient.ts`); only a call that got no answer shows "Could not reach the server".
- **Roles.** `web_app` may select, insert and update the four account tables and delete
  invitations, write `blog_posts` (§5.7), `rate_limits`, `lifestyle_items`, `lifestyle_categories` (§5.10) and
  `pick_votes`, `name_reports`, `player_blocks`, `private_boards`, `private_board_members` and `private_board_invites` (§5.11)
  and `watchlist` (§5.12), `xp_adjustments`, `stream_links`, `stream_pictures`, insert `achievement_awards` (§5.11), and delete `app_users` (deleting an account),
  and read `pick_results`, `stock_of_the_day`, `xp_events`, `player_stats`,
  `player_xp` and `xp_ledger`; nothing else. The password gate lets `/api/auth/*`, `/api/stripe/webhook` and
  `/api/test/*` through, and the pages `/lifestyle` (§5.10), `/delete-account`, `/privacy`, `/terms` and `/disclaimer` (§5.8). At launch, `PUBLIC_SITE=1` removes the password gate.
- **Off by default.** Without `NEON_AUTH_BASE_URL` (and always in demo mode) accounts are off and
  everyone sees everything, as before.
- **Tests.** `AUTH_FAKE=1` (a signed test cookie, `/api/test/sign-in`; `/api/test/otp` stands in
  for emailed codes and accepts `123456`; addresses starting `unverified` begin unconfirmed;
  `/api/test/google` stands in for Google and does what the test's `sad_fake_google` cookie says) and `STRIPE_FAKE=1`
  (checkout and portal apply synthetic events) exist for e2e only and are refused when `VERCEL`
  is set.

### 5.7 Weekly blog
Weekly articles for readers and search engines, built from this site's data and web research.
- **Draft.** `python -m jobs.blog` runs in the `Weekly` workflow (Sunday 03:00 UTC, last, even
  if a step before it failed; run by hand with `force` to write the week's draft again, `date` for
  a past week, `blog_only` to skip the other steps). The article takes two or
  three of the week's stocks of the day (Monday to Sunday) and explains how each did over the
  last three to six months against the market and against its closest competitors, and why. It
  never refers to when a stock was featured. `jobs/blog/facts.py` chooses the stocks with the
  biggest gap with the S&P 500 over three or six months, from different sectors where possible,
  and gathers for each: its moves over 1, 3, 6 and 12 months against its sector and the S&P 500,
  key stats, beta, its typical earnings-day move, ratios (TTM, last fiscal year, sector median and
  percentile), revenue and net income, and six months of filings and headlines; the same, with
  four months of news, for up to four companies in its SEC industry (largest first) and four of
  the stocks that move most like it (correlation once the market is taken out, then raw, §6.3);
  and the three that move least like it; plus the S&P 500 and each sector over 3 and 6 months.
  Two Claude requests, through the single Claude client (`jobs/summary/service.py`): first
  `ClaudeResearch` (the web search tool, at most 15 searches) researches each stock, its
  competitors and the macroeconomic drivers and returns notes in its own words with sources
  named; the notes are not stored, only the pages' titles and addresses with the draft. Then
  `ClaudeJson` writes a 1,000–1,500 word article from the facts and the notes. If the research
  fails the article is written from the facts alone. Headlines are titles only; no article text
  is quoted or stored (§1); no advice. The reply is cleaned to the site's Markdown subset (links
  only to the stocks in the facts) and stored in `blog_posts` (migration 0012) as a **draft**:
  one per week; `--force` writes it again unless it is published. Without `ANTHROPIC_API_KEY`
  the job does nothing.
- **Review.** `/admin/articles` lists drafts first; `/admin/articles/<id>` edits the title,
  address (slug), summary and body (Markdown), with a preview of the saved version, and saves,
  publishes, unpublishes or deletes. "New article" starts a hand-written one. Writes go through
  `web_app`; every action checks the admin again.
- **Read.** `/blog` and `/blog/<slug>` show published articles to everyone, free visitors
  included (drafts are 404), with page metadata and schema.org `Article` data. The Markdown subset
  (`web/lib/markdown.tsx`: `##` headings, paragraphs, `-` lists, bold, italic, links to our pages
  or https) is rendered as React elements, never raw HTML. AI-drafted articles say so under the
  text, with the disclaimer.

### 5.8 Legal pages and indexing
- **Pages:** `/disclaimer` ("Not investment advice": picks are a random draw; no adviser
  relationship; data can be late or wrong; AI-written text; past performance; holdings),
  `/terms` (accounts, monthly billing and cancellation, acceptable use, no warranty, liability)
  and `/privacy` (what is collected, why, cookies, processors Neon, Stripe, Vercel, Sentry,
  Zoho and Resend, retention, rights). Every footer links to all three, and they open without the site password: app
  stores ask for a privacy policy that anyone can read. They must describe what the code does:
  a new service, cookie or data store updates `/privacy` in the same change.
- **Who:** `LEGAL_NAME`, `CONTACT_EMAIL` and `LEGAL_JURISDICTION` (`web/lib/legal.ts`), so no
  personal details are in the repository. Templates: have them reviewed before launch.
- **Indexing:** `indexable()` (`web/lib/demo.ts`) is true on the demo and with `PUBLIC_SITE=1`.
  Then `robots.txt` allows crawling (not `/api/`, `/admin`, `/account`, `/auth/`, `/login`) and
  names `/sitemap.xml`, and the `noindex` header and meta tag go away. The sitemap lists `/`,
  `/about`, the legal pages, and on the public site `/pricing`, `/delete-account`, `/blog`, `/lifestyle` with its categories and every published
  article (with its last change); on the demo, `/past-picks` and every stock. Member-only stock
  pages are not listed on the public site. The private site's sitemap is empty.
- **What search engines and AI assistants read** (`web/lib/seo.ts`): the homepage's title is the site's
  name and what it does, and its description names today's stock. Every page open to everyone has its
  own description and a canonical link, so the `vercel.app` copy counts as the same page. The homepage
  carries schema.org `Organization` and `WebSite`, articles carry `Article`. Shared links show
  `public/og.png` (no market data on it). On the real site, stock pages and `/past-picks` are `noindex`:
  visitors see only the membership offer there. `/llms.txt` lists the open pages and the articles for AI
  assistants (404 on the private site and the demo). AI crawlers follow the same `robots.txt` rules as
  the others: none is singled out.

### 5.9 Error tracking
Sentry (`@sentry/nextjs`): `instrumentation.ts` (server and edge, plus `onRequestError`) and
`instrumentation-client.ts`, settings in `web/lib/sentryOptions.ts`: errors only
(`tracesSampleRate: 0`), environment from `VERCEL_ENV`. Off without a
DSN (`NEXT_PUBLIC_SENTRY_DSN` for the browser, baked in at build; `SENTRY_DSN` or the same for
the server), as in development and e2e. A report holds the error, the page's address without its
query and the browser's name: no IP address, cookies, other headers, form contents, query, variables
or trail of earlier clicks and pages. Sentry collects all of these unless told otherwise, so
`dataCollection` lists every kind (a kind that an update adds fails the build until it is decided), and
`web/tests/sentryOptions.test.ts` runs the real Sentry code on a request that breaks. The browser
sends nothing on a visit without an error. With `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and
`SENTRY_PROJECT`, the build uploads source maps and deletes them from the output.

### 5.10 Lifestyle
A page to shop from: a few curated things in categories, each linking to a shop. It starts with
books (Amazon), clothing (sleeveless vests by brand: Amazon or the brand's shop) and flights to
financial centres (Booking.com); the admin adds others.
- **`/lifestyle`** shows the first items of each category: a row of five on wide screens, four at
  900 px or less, two by two on phones (≤ 640 px). With more than four, a "Browse books" button with
  their number leads to the category's page. Items with a picture come first; as only Amazon's
  answer tells whether it has one, an item found without gives its place to the next. The stock
  page's section menu (§5.3) jumps between the categories and stays in view, marking the one in
  view with the yellow bar; at the bottom of the page it marks the one clicked, else the last.
- **`/lifestyle/<category>`** shows all of one category in the admin's order, with the items'
  notes (the main page leaves them out next to a picture). The same menu leads to the other
  categories and back ("All"). An unknown or empty category is a 404.
- **An item** is its picture, author or brand, title and a "Buy on Amazon" button at the bottom.
  All of it leads to the shop, the picture too.
- **Data:** `lifestyle_categories` (migration 0033): slug (the page's address, made from the first
  name and never changed), name, introduction, the button's words, the kind of picture (2:3 cover,
  square photo or none), position. `lifestyle_items` (migration 0014): category, title,
  subtitle, note, `url` (https only, or empty), `cover_url` (migration 0026, https or empty),
  position, visible. The pages read them through `web_ro`; the admin edits them at
  `/admin/lifestyle` through `web_app`: items can move to another category, and only an empty
  category can be deleted. Only visible items with a link show; an empty category is left out.
  Before 0033 has run, the pages show the three first categories, which can't be edited yet.
- **Affiliate IDs:** the stored link is the plain one. `web/lib/affiliate.ts` adds `tag=` from
  `AMAZON_ASSOCIATE_TAG` to Amazon links and `aid=` from `BOOKING_AFFILIATE_ID` to Booking.com
  links when the page renders, and leaves a link that already has one alone. Empty = plain links.
- **Links** open in a new tab with `rel="sponsored noopener"`.
- **Images** are loaded by the visitor's browser from Amazon's image server
  (`m.media-amazon.com/images/P/{ASIN}…`), the ASIN read from the item's `/dp/` link
  (`web/lib/covers.ts`). `cover_url` replaces it. With neither, or when Amazon answers with its 1×1
  placeholder, a plain card with the title and subtitle shows.
- **No prices, stock levels or star ratings:** Amazon lets affiliates show prices only through its
  own links or its API.
- **Disclosure** at the top of every page: a purchase may earn a commission, and "As an Amazon
  Associate I earn from qualifying purchases." `/privacy` and `/terms` say the same.
- **Access:** open without the shared password, the categories' pages too (affiliate programs
  review them before accepting a site), in the header and the public sitemap. Not in the demo (404).

### 5.11 Votes and leaderboard
Registered users call the stock of the day twice: will it close higher or lower a week later, and
90 days later? Each call is a vote of its own, with a horizon in calendar days (`HORIZONS`: 7, 90).
- **Who votes:** any signed-in account with a confirmed email (§5.6), once per pick and horizon, on today's pick only (UTC date).
  A vote is final. Before today's row is stored (just after midnight, until `pick-guard`) the box
  says voting opens shortly. Visitors see Register and Log in instead of the buttons, and players who
  have not confirmed their email do it in the box, by emailed code: the vote buttons then take its place. Off when
  accounts are off (the demo): no box, no header link, `/leaderboard` is 404.
- **The box** sits under the stock header on `/` (`web/components/VoteBox.tsx`), one of the few
  boxes on the stock page (§5.4): one box with nearly square corners and none inside it, its parts
  set apart by hairlines. "Up or down?", then the close the votes are scored against
  ("Will KO close above or below $94.18, its close on 11 Dec 2026?", the stock's last close before
  the pick date) and a status pill with the time left to vote ("Closes in 5 h 12 min", counting
  down to midnight UTC from the server's clock; "Voting closed" after it). Under them a panel per
  horizon ("1-week call", "90-day call"), two equal columns on wide screens and one above the other
  on phones, each with "When is it scored?", which opens one sentence with the two closes it compares
  and how the second is found (the 7 or 90 days run from the last close before the pick day; a
  weekend or holiday takes the close before it), the XP on offer ("+10 XP · +25 if right") and big Up / Down buttons, each with the logo's
  candles climbing or falling (`web/components/CallMark.tsx`). A vote goes through the server action
  `voteOnToday(pickDate, horizon, direction)` (`web/app/voteActions.ts`), which checks the viewer,
  their confirmed email, the rate limit, the horizon and today's date again, and refuses a pick date that is not today's:
  a page left open past midnight says voting has closed rather than vote on a pick it never showed
  (its buttons turn off when the countdown ends). After a vote its panel shows a check mark (about
  one second), then shrinks to what matters: the call (the candles cut out of a solid circle, and
  "You said Up", both in the bar's green or red), the XP earned (+10) with what a right call adds under it ("+25 if right"),
  and the crowd's split for that horizon as a green and red bar with the percentages and the number
  of votes (robots included; shown only after voting). The dates are left to the list of calls. With
  both votes cast the box is "Your calls on KO", with "View my calls" (the list on `/leaderboard`)
  beside the title, and the two panels, also on load. A
  signed-in player's level is one thin line at the foot: "Lv n", the title (not on phones), a
  progress bar, the XP to the next level and the current streak of days, linked to `/account`.
  Reduced motion: no animation.
- **Scoring** (`python -m jobs.votes`, nightly after `pick`), per pick and horizon H: start = the
  last session before the pick date (the latest close when voting opens); end = the last session
  on or before start + H days. Outcome `up` or `down` from the two split-adjusted closes; `flat`
  when equal. Scored once the calendar holds the end session and the stock has a close after
  start, and not while the stock waits for a full re-download (a new split). Still missing prices
  30 days after the end session: `void`. Flat and void count for nobody. One `pick_results` row
  per pick and horizon, never changed. The scores and their XP are one transaction, so a scored
  call always has its XP. For days not stored yet, both the job and the website
  (`web/lib/voteDates.ts`) take weekdays less the regular NYSE holidays: a week that ends on a
  holiday is scored on the night of the close before it, not after the next session.
- **Results reveal** (`web/components/ResultsReveal.tsx`; data `web/lib/reveal.ts`, rules
  `web/lib/revealRules.ts`). A signed-in player's calls scored since the last ones they were shown
  open the homepage, above the day's stock: "Your results are in". The latest three calls (by the
  close that decided them) each show the stock, the pick day, the call ("Your 1-week call: Up"), the closes from the one
  before the pick to the deciding one as a line (a dashed line marks where it started), the change
  and both closes, "Right", "Wrong", "Flat: not counted" or "No prices: not counted", and the XP it
  earned, with what came from going against the crowd or from a run of right calls; any others are
  counted in a sentence. Under them: the XP of all of them, how many were right, the level bar
  filling from the XP before them to the XP now ("Level up!" when they reached a new one; the
  separate notice then stays quiet), and the place on the lifetime XP board, with "Up N places
  since <day>" when it is better than before the day of the first deciding close (from the dated
  `xp_ledger`, both times ranked the same way). A place lost is not pointed out, only the place now
  is given. When nothing was earned: "No extra XP this time." It plays once in order (each line
  drawn, then its verdict, then the XP), about three seconds in CSS alone; reduced motion shows it
  all at once. Three seconds on a visible page, or "Got it", counts as seen
  (`app_users.results_seen_at`, migration 0030, so on every device), but the card stays until the
  player leaves or closes it, even when the page refreshes under it. Existing players started from the day of
  the migration and new accounts start from the day they join. "See all your calls" leads to the
  list on `/leaderboard`. The card reports past closes only: no forecast, no advice.
- **Notifications** (`/notifications`, noindex, signed-in users; the bell in the header; rules and
  wording in `web/lib/notificationRules.ts`, data in `web/lib/notifications.ts`): the last 30 days,
  newest first, each line with how long ago it was and a link to what it is about; 20 lines, then
  "Show more". A visitor is sent to log in.
  - **Kinds**, each with a switch on the page: a call is scored (right, wrong, or not counted, with
    the move and the XP); a level or an achievement (backfilled ones are left out; a night that
    passes several levels says the last); an invitation to a private leaderboard, until it is
    answered; members' watchlist: an earnings release, insider trades (one line for each stock and
    night: how many bought and sold, and for how much) and moves of 5% or more in a day (one line for
    each day, the largest five named), only since the stock was added; a new blog article (the only
    one off unless switched on). A kind that is off is neither listed nor counted. They say what
    happened: no forecast, no advice.
  - **Nothing is stored when something happens**: the list is worked out on each read from the
    scores, XP, awards, invitations, filings, prices and articles, so the jobs do nothing for it. A
    line's time is when it reached the site, not when it happened: `pick_results.resolved_at`,
    `filings.added_at` (null, so never listed, for the filings stored before migration 0037),
    `insider_filings.fetched_at`, and for a price the end of the first nightly price update
    (`job_runs`) after that day's close. Filings more than a week old when they arrive, such as a new
    listing's history, are not news.
  - **The bell's number** ("9+" from 10) is what is newer than `app_users.notifications_seen_at`,
    without the calls and levels that the homepage's results card has already shown
    (`results_seen_at`). Opening the page on a visible tab moves it to the newest line, on every
    device; the new lines keep their yellow dot for that visit. The number is streamed after the page, which
    never waits for it, and the bell shows without one if it can't be read. Players start from the day
    of the migration, new accounts from the day they join. Until the migration has run there is no
    bell and the page is a 404.
  - `app_users.notify` holds only the switches that are not at their default.
- **Leaderboard** (`/leaderboard`, public, in the header and the sitemap): a 1 week / 90 days
  switch (`?h=90`); each horizon has two top-50 tables, most right guesses (ties: better accuracy)
  and best accuracy (right / (right + wrong), at least `LEADERBOARD_MIN_VOTES` (default 10) scored
  votes; ties: more right guesses). The signed-in user gets their record for that horizon (right,
  wrong, accuracy, waiting, rank), their row highlighted and their 40 latest votes of both
  horizons with results.
- **Seasons:** calendar quarters (Q1 = 1 Jan to 31 Mar), from Q4 2026, when voting opened
  (`web/lib/seasons.ts`). Every tab (1 week, 90 days, XP) has a "Season" picker: each quarter so
  far (`?s=2027-q1`) and Lifetime (`?s=all`). The page opens on the current quarter; the tabs
  keep the season. A vote counts in the quarter of the close that decides it
  (`pick_results.end_session`), so a quarter's boards are final on its last day; a late-March
  1-week call, or a 90-day call from the quarter before, lands in the next or current quarter.
  Quarterly XP is the XP earned in the quarter (`xp_ledger`, a view: a vote on its pick day, an
  award for a scored vote on its deciding close, a streak award on its day, an achievement on the
  day it was recorded). Levels and the level
  card stay lifetime. Under the picker: the quarter's dates and the days left, or "Final".
- **XP and levels** (values in `shared/xp.json`, copied in `web/lib/xp.ts` and checked by its
  tests). A vote is worth 10 XP at once. A right call adds 25 (1 week) or 60 (90 days) once
  scored, plus 12 or 30 more when most of that pick's voters, for that horizon, said the other
  way. A streak of days with a vote earns 5 XP on its third day, growing by 5 a day to 25 a day,
  plus 50, 150 and 500 on reaching 7, 30 and 100 days; one missed day a week (a freeze) keeps it.
  1-week calls right in a row earn 10 from the third on, growing by 10 to 30; flat and void
  results neither extend nor break that run, and it waits at a vote not scored yet. `jobs.votes`
  (`jobs/votes/xp.py`) writes each award once to `xp_events`, from the votes and scores, which
  never change; `--rebuild-xp` recomputes them all after a change of values. `player_xp` (a view)
  adds 10 per vote to the awards, so a vote counts right away, and the achievement awards. `player_stats` keeps each player's
  streaks as of the run (days through the day before); the website adds the days with a vote
  since then. Nine titles (Market Rookie 0, Junior Analyst 250, Research Associate 750, Equity
  Analyst 1,500, Senior Analyst 3,000, Portfolio Manager 6,000, Managing Director 12,000, Chief
  Investment Officer 25,000, Market Legend 50,000) have five levels each, I to V, splitting the
  title's span evenly (Market Legend runs to 100,000): levels 1 to 45. XP has no money value,
  cannot be bought and Premium gives none.
- **Where levels show:** every name on the leaderboard carries "Lv n" and its title; an XP tab
  (`?h=xp`) ranks the top 50 by XP and shows the player's level card (title, progress bar, XP to
  the next level, daily and right streaks), the tier list and how XP is earned; `/account` has the
  level card. After a vote the row's check mark shows "+10 XP". When the level is higher than the
  last one this browser saw (`stockaday.level` in localStorage), a "Level up!" notice shows once.
- **Names:** `app_users.nickname`, set under "Leaderboard name" on `/account` with a confirmed email (§5.6): 3–20 letters,
  digits, spaces, `-` and `_`, unique regardless of case, with "Player <n>" and names that pass for the site or its team
  refused, look-alike digits and separators included: "Admin1", "stock_a_day"
  (`web/lib/teamNames.ts`, `web/lib/nickname.ts`). Until set, the player shows as
  "Player <player_no>". The board never shows emails or account names.
- **Word filter** (`web/lib/nameFilter.ts`, pure and tested): a player cannot pick a leaderboard name, nor
  name a private leaderboard, with an English or French slur, insult or vulgar word. It reads
  through digits (`sh1t`), stretched letters, mixed capitals and letters spelled out (`f u c k`).
  Most words count only when they stand alone, so Scunthorpe, Therapist or "Class 455" pass. It
  checks names as they are picked, not those already in use, and not what an admin types.
- **Name reports** (`name_reports`, migration 0036, `web/lib/nameReports.ts`). A profile has "Report this
  name" under the player's name, for a name they chose: not for "Player <n>", a robot or yourself.
  A visitor logs in first. The reporter says that the name is offensive or pretends to be someone else;
  one report per reporter and name, and the player is not told who made it.
  - `/admin` lists the reported names, most reported first, with the reasons and who reported them.
    "Remove the name" puts "Player <n>" back, and nobody can pick that name again (whatever its
    case) while the reports exist; "Keep the name" closes them. If the player has changed it
    since, the list says so and offers "Dismiss".
  - Setting or clearing a player's name by hand (`/admin/users/[id]`) settles the open reports of the old
    one, and gives a removed name back when the admin types it.
  - The rows go with either account.
- **Blocking a player** (`player_blocks`, migration 0038, `web/lib/blocks.ts`; app stores ask for it
  where players see each other's names). "Block this player" is under the name on a profile, for anyone but
  a robot or yourself, and "Block" is on an invitation, whose sender may have no profile yet. A visitor
  logs in first. The player is not told.
  - Whoever blocks them no longer sees them on any leaderboard: their row is left out, the others keep
    their rank, and the board says that blocked players are not shown. Their profile shows only that
    they are blocked, with "Unblock". A private leaderboard of theirs shows its owner as "a player you
    blocked".
  - Their invitations are not shown, on `/account` or in the bell. They stay in the table, so to the
    sender they look unanswered.
  - They leave the blocker's own private leaderboard, with any invitation to it, and cannot be invited
    or join by its link ("You can't join this private leaderboard."). Unblocking does not bring them back.
  - `/account` lists the blocked players, when there are any, with "Unblock".
  - Totals that name nobody (the crowd's votes, a rank "of 120") still count them. Until the migration
    has run, nothing about blocking shows.
- **Player profiles** (`/player/<player_no>`, `web/lib/profile.ts`, noindex, not in the sitemap).
  A name on a board links to that player's profile; your own name links to `/account`. Your own
  profile says "This is how other players see you". The profile shows: the name, an initial
  coloured by title, level and title, and the month the account was made; the record per horizon
  (right / scored, accuracy, waiting); ranks on the public boards (XP and right guesses per
  horizon, this season and lifetime, linking to each board); the level card with streaks;
  accuracy by season and horizon (0–100% bars with a 50% mark and the counts); the share of Up
  and Down calls and accuracy on each; right calls against most of the crowd; accuracy by sector
  once a sector has `PROFILE_SECTOR_MIN` (default 5) scored calls; and the 20 latest calls. A
  signed-in visitor also sees "You and <name>": the picks both voted on, how often they agreed and
  who was right. Only votes on finished pick days (before today, UTC) count anywhere on a profile,
  so nobody can copy a call while voting is open; a player with none is a 404. A profile never
  shows an email, an account name or private leaderboards.
- **Achievements** (`web/lib/achievements.ts`, the rules, pure and tested; totals from
  `web/lib/achievementStats.ts`): 36, each with a name, a short description, its own badge and a
  difficulty that sets the badge frame's colour: white easy, yellow medium, pink hard, purple super
  hard (`web/components/Achievements.tsx`). A badge is a picture, `web/public/achievements/<code>.webp`
  (192 px, shown at 56 in the lists, with no box around each): a hexagonal medallion with a
  symbol, made with ChatGPT's image tool for this site. A locked one shows the same picture in
  grey, faded. The "Achievement
  unlocked!" notice shows the first new one's badge. A unit test checks every achievement has its
  picture and none is left over. Groups: voting (1, 10, 100, 500 votes; both horizons on one
  pick), daily streaks (3, 7, 30, 100 days), right calls (first; first 90-day; 10 right 90-day; 3,
  7, 15 and 20 one-week calls right in a row; a right call on a Fortune 500-sized company: not a
  foreign filer, latest fiscal year's revenue in `financial_statements` at least $7.4 billion,
  `FORTUNE_REVENUE`), wrong calls (Rainy Day, the first; Cramer, 5 one-week calls wrong in a row,
  in pick order, flat and void calls skipped), the crowd (1 and 10 right calls against most voters),
  skill (5 right Up and 5 right Down; right calls in 5 sectors; 10 right in one sector at 70%+;
  60% over 50 and 70% over 100 scored calls), seasons (a finished season's top 3, or first, on
  any public board), levels (Junior Analyst, Equity Analyst, Portfolio Manager, Market Legend)
  and social (a leaderboard name; a private leaderboard; 50 members in it; a linked Twitch or Kick
  channel). All are worked out at request time from stored data (votes, scores, `player_stats`,
  `player_xp`, seasons, names, private leaderboards, `stream_links`, and the market data's
  `financial_statements`), so none can be lost. Each is worth XP once, by difficulty: easy 25, medium
  75, hard 200, super hard 500 (`ACHIEVEMENT_XP`; 6,000 for all 36). The website records the award
  in `achievement_awards` (migration 0023; one row per player and achievement, never removed)
  whenever it works out a player's achievements: their account page, their profile, and for every
  player who has voted or linked a channel when the nightly job calls `/api/revalidate`. An award
  can lift the level and so earn a level achievement: the rules run again until nothing new is
  earned. An award counts in the season of the day it was recorded; the achievements a player had
  earned before achievements gave XP (`app_users.achievement_backfill`, true for accounts that
  existed then) are recorded with no day, so they add to lifetime XP and the level but to no
  season. `/account` lists all of them,
  earned first, with progress on locked ones ("42 of 100 votes"); a profile shows only the earned
  ones and the count. When the account page shows an achievement this browser has not seen earned
  (`stockaday.achievements` in localStorage; the first visit just records them), an "Achievement
  unlocked!" notice shows once.
- **Streaming channels** (`web/lib/streams.ts`, rules in `web/lib/streamRules.ts`; table
  `stream_links`). "Streaming" on `/account` links a Twitch or Kick channel by signing in to the
  platform (OAuth: `/api/stream/<platform>/connect` then `/callback`), so only the channel's owner
  can link it. Connect keeps a random state, the player's id and (Kick, which requires PKCE) the
  code verifier in a signed, httpOnly cookie on `/api/stream` for 10 minutes; the callback checks
  them against the signed-in player, trades the code for a token, reads the channel (Twitch
  `helix/users`: id and login, no scope; Kick `public/v1/channels`: id and slug, scopes `user:read
  channel:read`), revokes the token at once, and stores only the channel's id and name. A channel
  belongs to one account (`UNIQUE (platform, channel_id)`); linking it again moves nothing and says
  so. Unlinking deletes the row, and the last one ends the Streamer plan (§5.6). A platform shows only when its keys are set (`TWITCH_CLIENT_ID`
  and `TWITCH_CLIENT_SECRET`, `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET`); with `AUTH_FAKE=1` the
  sign-in is skipped and a made-up channel is linked, for the e2e tests. The leaderboards and the
  player's profile show a small Twitch or Kick icon next to the name, opening the channel in a new
  tab (`rel="nofollow noopener"`).
- **Stream pictures** (`web/lib/streamPictures.ts`, rules in `web/lib/pictureRules.ts`; migration
  0035). A streamer (§5.6) can put a picture on the left and one on the right of the page, for the
  people watching their stream: a schedule, a sponsor, a joke. **Only the streamer's own screen
  gets them**, on every page with the header (`StreamerPictures`), so nobody else's page changes.
  - **Fit.** The sides are what the window leaves beside the 1,048 px of content, up to 480 px wide
    each, from under the header to the bottom. A picture takes as much of that as its shape allows:
    whole, never cropped or stretched. It stays in place while the page scrolls, above the section
    menu's full-width bar and the loading placeholder. Under 1,440 px of window nothing shows.
    Under each, "Added by" and the channel, so a streamer's sponsor does not pass for ours.
  - **Panel** on `/account`, for streamers: add, replace and remove each picture, and a switch that
    hides both without deleting them (`app_users.show_pictures`). It gives the space in the current
    window, measured live, and recommends 800 × 1600 px; a picture with too few pixels for the
    space gets a warning. `e2e/stream-pictures.spec.ts` checks that space against the real one.
  - **Files.** JPG, PNG or WebP, still pictures only. The browser redraws a picture to at most
    960 × 2300 px and 700 KB before sending it (WebP where it can), which also drops a photo's
    place and date. The server reads the type and size from the bytes themselves and keeps the file
    in `stream_pictures (user_id, side, mime, width, height, bytes)`, at most 1.4 MB per streamer.
    `/api/stream-picture/<side>` serves it to its owner (an admin only while seeing the site as a
    streamer, §5.6), or to an admin with `?user=`; anyone else gets a 404. Changes count against 20
    a minute per IP. Both go when the plan ends or the account is deleted.
- **Robot players** (`jobs/bots/`, `python -m jobs.bots [--date]`; migration 0024). To make the
  game look used, 100 robot accounts vote on each day's pick, run by `pick-guard` once today's row
  exists. They are always labelled: `app_users.is_bot`, and a robot icon ("Robot player") next to
  the name on every leaderboard and on the profile, which also says "Robot player: an automated
  account."; a note on `/leaderboard` explains them, and so do the terms. Nothing says how a robot
  votes.
  Otherwise they are players like any other: they rank, can top a board, earn XP and achievements,
  and their votes count in the crowd's totals and for Contrarian. Each has a fixed chance of voting
  on a given day (`bot_vote_chance`, evenly from 19 in 20 down to 5 in 20) and a style
  (`bot_style`: 15 always up, 10 always down, the rest a coin flip); when it votes, it always
  votes on the week and on 90 days 70% of the time. The choices are seeded by day and robot, so a
  rerun changes nothing (`ON CONFLICT DO NOTHING`). The job creates any missing robot first (made-up
  names such as "Chrome Bull"; one a person already uses gets the robot's number added), with
  `bot-NNN@bots.invalid` addresses; robots cannot sign in. Suspending a robot in the database stops
  it voting. Robots can't be invited to private leaderboards, and the admin lists and counts them
  apart from accounts.
- **Model robots** (`bot:101`–`bot:110`, `bot_style = 'model'`, `bot_vote_chance = 1`; migration
  0029). Ten more robots vote every day on both horizons. Each specializes in one: its call there
  comes from a model; on the other it flips a coin. Five specialize in the week, five in 90 days:
  | Robot | Model (`jobs/bots/models.py`) | Inputs |
  |---|---|---|
  | Delta Hawk | `rebound_7` | the last 5 sessions' move over its volatility |
  | Gamma Owl | `snapback_7` | the last day's move, the week's move against the S&P 500, the S&P 500's week |
  | Sigma Fox | `kalman_7` | the price's distance from its Kalman level, and the Kalman slope |
  | Vector Lynx | `montecarlo_7` | 2,000 bootstrapped 5-session paths |
  | Tensor Wolf | `ensemble_7` | all eleven features |
  | Alpha Bison | `momentum_90` | the return from 12 months to 1 month ago |
  | Omega Tortoise | `trend_90` | distance from the 200-day average and the 52-week high, Kalman slope |
  | Theta Elk | `reversal_90` | the month's move over its volatility, the volatility |
  | Kappa Heron | `montecarlo_90` | 2,000 bootstrapped 62-session paths |
  | Lambda Moose | `ensemble_90` | all eleven features |
  - **Features** (`jobs/bots/features.py`), from split-adjusted closes up to the last session before
    the pick date (what a player sees when voting opens), on the `^GSPC` calendar: z1, z5, z21 (the
    last 1, 5 and 21 sessions' log move over the 63-session daily volatility × √n), rel5 (the
    stock's 5-session move minus the S&P 500's, same scale), mkt5 (the S&P 500's 5 sessions over its
    own volatility), mom (log close 21 sessions ago over 252 sessions ago, clipped to ±2), high (log
    distance below the 252-session closing high), ma200 (log distance from the 200-day average),
    vol (log yearly volatility), kdev and kslope (a local-linear-trend Kalman filter on the log
    price, noises 0.05 and 0.0005 against 1 for the observation, in units of daily variance:
    the price's distance from the filtered level over daily volatility, and the slope over a month
    over monthly volatility). A stock needs 260 sessions; with fewer, a logistic model sees the
    average stock (its intercept).
  - **Logistic models:** P(up) = 1 / (1 + e^−(b₀ + b·z)) on standardized features, fitted by Newton's
    method with a ridge penalty of 5 on b (not b₀). b₀ carries the market's upward drift, so a weak
    signal leaves the call at up: over 2021–2026, "always up" was right in about 52% of weeks and 53%
    of 90-day windows, more than any one signal alone.
  - **Monte Carlo models:** the last 252 daily log returns, winsorized at median ± 5 × 1.4826 MAD,
    demeaned and resampled with replacement into 2,000 paths of 5 or 62 sessions (seeded by model,
    pick date and stock), plus a drift: the stock's mean return shrunk toward the market's long-run
    mean with weight 0.0005² / (0.0005² + var(r)/n). P(up) is the share of paths that end higher.
  - **Call:** up when P(up) ≥ 0.5, else down; the other horizon is a seeded coin flip.
  - **Training** (`python -m jobs.bots --train`, in the `Weekly` workflow after `scores`): every
    stock with prices, delisted ones included, one row every 5 sessions; the outcome is the vote's
    own (§5.11 scoring windows; flat left out). Each logistic model is fitted on every known
    outcome. A walk-forward backtest over the last 4 blocks of 126 sessions fits each block only on
    outcomes known before it starts (Monte Carlo: 1,500 rows a block, 500 paths), and reports
    accuracy, "always up" on the same rows, and the share of up calls. Stored in `bot_models`
    (`params`, `backtest`), printed by the job and kept in `job_runs.stats`. If no model is stored
    yet, the daily run trains first. The signals are computed only over the sessions with stock
    prices, not the index's whole history since 1928, which only gives the market's long-run mean.
    About 25 seconds and 2 GB for 5,000 stocks. If the models fail, the other
    robots still vote, the model robots sit the day out, and the step fails (run `partial`) so the
    failure shows; it runs last in `pick-guard`.
- **Private leaderboards** (for streamers and friends; `web/lib/privateBoards.ts`, rules in
  `web/lib/boardRules.ts`). Any signed-in player may create one (at most one each) from
  "Private leaderboards" on `/account`: a name of 3–40 letters, digits, spaces and `' . ! & - _`,
  with names that pass for the site or fail the word filter (above) refused. The owner invites players by leaderboard name (any
  case; "Player <n>" for one without a name; at most 100 waiting invitations), cancels
  invitations, removes members, renames or deletes the board, and shares a join link
  (`/leaderboard/join/<code>`, 12 characters, noindex) that any signed-in player can open to join
  with one click; "Reset the link" makes old copies invalid. Invited players accept or decline on
  `/account`, which also lists the boards they are in, with Leave. A board holds at most 500
  members, owner included; a player is in at most 10 boards of others. The owner cannot leave
  their own board, only delete it. Changes go through server actions (`web/app/account/
  boardActions.ts`), rate-limited (`board` scope) and checked again in a transaction that locks
  the board and the player. On `/leaderboard`, a member sees a "Board" picker (Everyone and their
  boards; `?b=<id>`), kept across the tabs and seasons: the same 1 week, 90 days and XP boards,
  limited to members, with every member's whole voting record counted, and a header with the
  board's name, owner and member count. Anyone else gets 404 for `?b=`. Private boards are
  noindex.
- **Data** (migrations 0015 to 0019, 0030 and 0036 to 0038): `pick_votes (user_id, pick_date, horizon_days, direction,
  created_at)`, written by `web_app`; `pick_results (pick_date, horizon_days, ...)`, `xp_events
  (user_id, kind, pick_date, horizon_days, xp)` and `player_stats`, written by the jobs and read by
  `web_app`; the `player_xp` and `xp_ledger` views; `app_users.nickname`, `player_no`, `results_seen_at`, `notifications_seen_at` and `notify`; `private_boards (owner_id unique, name, join_code)`,
  `private_board_members` and `private_board_invites`, `name_reports` and `player_blocks`, written by `web_app`. `/privacy` and
  `/terms` describe the votes, the public names, private leaderboards and the rules.

### 5.12 Watchlist and comparator

- **Members only.** `/watchlist` (noindex) sends a visitor to log in and shows a free account the
  paywall. The header has a Watchlist tab, and every stock
  page, the homepage included, has an "Add to watchlist" / "On your watchlist" button, for members.
  Its star fills with yellow at the click, before the save ends; if the save fails it goes back to
  what is stored, with a message.
- **Watchlist.** Up to 50 stocks (`MAX_WATCH`), oldest first: ticker, name, sector, last close,
  1-day change, a Compare box and Remove. A search box adds a stock (choosing a result adds it, it
  does not open the page). Delisted stocks can stay, flagged.
- **Comparator**, at the top: up to 5 of the watched stocks (`MAX_COMPARE`), one column each, ticked
  in the list or taken out with ×. A newly added stock joins it while it has room; with 5 ticked,
  the other boxes are disabled. Rows (`web/lib/compare.ts`, pure, unit-tested):
  - Price: last close, 1 day, 52-week range, distance below the 52-week high, 3-month average volume.
  - Valuation: market cap, P/E and EPS (TTM), with the stock page's n/a and n/m reasons (§6.2).
  - Performance and risk: year to date, 1-year volatility, beta, maximum and current drawdown (§6.3).
  - Financial ratios (§6.4): the period row, then each group with the newest period of each stock
    (the latest twelve months, else the last fiscal year), leaving out ratios no compared stock has.
  - Where one side is better (the ratio's `better`, higher YTD, lower volatility, smaller
    drawdowns), the best value is marked green when at least two stocks have one and they differ.
  The row labels stay in place while the columns scroll sideways on phones.
- **Data** (migration 0020): `watchlist (user_id, security_id, compared, added_at)`, written by
  `web_app` and deleted with the account. Every action checks the member again, counts against
  the `watch` rate limit, and the limits are checked again in a transaction that locks the
  member's `app_users` row. `/privacy` describes the watchlist.

---

### 5.13 Sponsored cards
One small affiliate card, for visitors without a membership, to earn from readers who want more
research than the site gives. No ad network and no exit pages.
- **Where:** stock pages and the homepage's stock, under the news and filings (Seeking Alpha
  first, else Simply Wall St); blog articles, after the text (Simply Wall St first, else Seeking
  Alpha). One card a page at most. Never next to the vote, on the leaderboard, the account
  pages or the Lifestyle page.
- **Who:** only visitors who don't have a membership (`viewer.premium` false): signed out,
  signed in without a subscription. Members and admins never see one, nor does the demo (its
  viewer is premium).
- **Links** (`web/lib/sponsors.ts`): `SEEKING_ALPHA_AFFILIATE_URL` and
  `SIMPLY_WALL_ST_AFFILIATE_URL`, the full https tracking links the programs give; `{ticker}` in
  one becomes the stock's ticker. A card shows only when its link is set and https. `/admin/lifestyle`
  says which are set.
- **Card** (`web/components/Sponsor.tsx`): "Sponsored · affiliate link", our own text and a
  coloured badge with the program's initials (no image, script or pixel from the program), a
  button that opens the link in a new tab with `rel="sponsored noopener"`. `/privacy` and
  `/terms` say what it is; it is an advertisement, not a recommendation.

### 5.14 The market page
`/market` (`web/app/market/page.tsx`), for every reader, rendered per request from `market_breadth`
and `sector_index` through `web_ro`. A Market tab in the header leads to it.
- **Breadth** (§6.9): a sentence on the latest session against 3 months earlier, a line chart of the
  share above the 50- and 200-day averages over the last 260 sessions, and mirrored bars of new highs
  (up) and new lows (down). Before the first analytics run with migration 0028, a line says the
  figures appear after the next nightly run.
- **Sector performance:** each sector index and the S&P 500 (`^GSPC`, price only) over the last
  1, 3 and 6 months (21, 63, 126 sessions), 12 months (252) and since the last session of the previous
  year, sorted by the 3-month return. A cell is shaded by its difference from the S&P 500 over the
  same sessions: within 1 point is neutral, then 1–3, 3–7 and more than 7 points, green above and red
  below, with a native title giving both returns. A return is blank when the base session is missing.
  On phones up to 640 px wide the five periods all fit, down to 320 px: short headers (1M, 3M, 6M, 1Y,
  YTD), and "returns in %" once in the header instead of a % in every cell. With less room, such as
  enlarged text, the table scrolls sideways in its own box, with the sector names fixed; the page
  itself never scrolls sideways (no page does: `e2e/phone-fit.spec.ts` checks the main pages at 412 and 360 px).
- A session for which most stocks have no price is skipped in both parts (`wellCovered`, the rule of §6.3), so
  the page shows the last complete session until the prices arrive.
- **Rotation:** the textbook order of sector leadership through a cycle (Owen and Griffiths, *Mapping
  the Markets*, 2006), labelled as history, not a forecast.

### 5.15 Screener
`/screener` (`web/app/screener/page.tsx`, noindex): members find stocks by their figures. The rules
are in `web/lib/screener.ts` (pure, unit-tested), the queries in `web/lib/screenerData.ts` (`web_ro`).
- **Members only.** Everyone else gets the paywall, with how many stocks each ready-made screen finds
  today but not which. Not in the demo (404): it has no scores.
- **Filters**, all optional and combined: sector; company size ($300M, $2B, $10B); P/E (15, 25); P/E
  against its own last 5 years (§6.7: under the 25th percentile, 25th to 75th, above); price swings
  (1-year volatility: 30%, 60%); 12-month price trend (the momentum percentile, in `factorWords`'s
  steps: top 20%, top 40%, bottom 40%, bottom 20%); financial strength (Piotroski's band); bankruptcy
  risk (Altman's zone); different insiders who bought in the 90 days before the latest session (§6.8).
  A stock without the figure is left out, and the page says why some have none.
- **Which stocks:** listed, with a price within 7 days of the latest session. Those under $2, or whose
  3-month average volume at the last close is under $250,000, are left out unless "Include stocks
  under $2 and barely traded ones" is ticked: close to the floor of the stock of the day (§4.2, which
  takes the median of 20 sessions). Delisted stocks never show.
- **Ready-made screens** (`PRESETS`), each with its number of matches. Their names describe the
  figures; none says to buy.
- **The address holds the whole screen** (`/screener?size=large&swings=calm&sort=pe&page=2`), so it can
  be bookmarked and Back undoes a change. Unknown values are ignored. Without JavaScript the filters
  are a plain form with a button.
- **Results:** 50 a page, sorted by size, P/E, P/E against its past, swings, trend, strength, insiders
  or ticker; stocks without the figure come last. A table on wide screens; at 760 px or less each
  stock is a block with its figures labelled, the ready-made screens are a row that scrolls sideways,
  and a "Filters" button folds the filters away so the stocks come first.
- **Speed:** opening every score document takes about 0.6 s for 5,000 stocks, so migration 0041 has
  Postgres copy the six values the screener needs into columns at each write (about 15 ms). A test
  checks that `jobs.scores` fills them all. Until 0041 has run, the page says that the screener opens
  after the next update.

## 6. Analytics definitions (exact formulas)

**Notation, for one stock on trading sessions t:**
- `P_t`: split-adjusted close.
- `D_t`: cash dividend with ex-date t, split-adjusted (0 if none).
- Total-return index:
  - `TR_0 = 1`
  - `TR_t = TR_{t−1} · (P_t + D_t) / P_{t−1}`
- Simple return: `r_t = TR_t / TR_{t−1} − 1`. Log return: `ℓ_t = ln(1 + r_t)`.
- `M_t`: the S&P 500 close (`^GSPC`, a price index without dividends). Its returns are `r^M_t` and `ℓ^M_t`.
- Standard deviations use sample statistics (ddof = 1).
- "Last N sessions" means the N most recent sessions up to and including the latest one.

### 6.1 Placing events on the chart (the session date)
Given an event timestamp `τ`, converted to America/New_York time:
- If `τ`'s date is a trading session and its time is before 16:00, the event goes on that session.
- Otherwise (after the close, on a weekend or on a holiday), it goes on the next trading session.

Trading sessions are the dates in `benchmark_prices`. For dates after the latest stored session, the next weekday is used provisionally and corrected the next night.

### 6.2 Key stats
- **Latest volume:** `V_latest`.
- **Average volume (3 months):** the mean of `V_t` over the last 63 sessions.
- **52-week high/low:** max of `high` and min of `low` over sessions with `t > latest − 365 days`.
- **Shares outstanding `S`:**
  1. Take the most recent positive `dei:EntityCommonStockSharesOutstanding` value (by as-of date) from a 10-K or 10-Q. A value more than 400 days older than the latest session is not used (`missing`).
  2. If the newest filing reports several different values for the latest as-of date, the company reports one count per share class: set `multi_class`. A stock is also multi-class when the universe flags it, or when its CIK is shared by more than one active ticker (BRK.A/BRK.B).
  3. Adjust for splits after that date: `S_adj = S · Π(split ratios with as-of date < ex_date ≤ latest)`.
- **Market cap:** `P_latest · S_adj`.
- **Diluted EPS, quarterly:**
  - Use `EarningsPerShareDiluted` facts lasting 80–100 days (fallback: `EarningsPerShareBasic`, flagged in the tooltip).
  - The fourth quarter is derived as `Q4 = FY − Q1 − Q2 − Q3`, where FY is the 350–380-day value. If only 9-month year-to-date figures exist: `Q4 = FY − YTD9M`.
  - When a value was restated (several values for the same period), the most recently filed one wins.
  - Each EPS value is divided by the product of the split ratios with ex-date after the date it was **filed** (not its period end), before quarters are derived. A filing made after a split already reports split-adjusted figures, including restated prior periods; adjusting by period end would divide them twice.
- **TTM EPS:** the sum of the 4 most recent consecutive quarters, with each gap between period ends between 60 and 100 days. Otherwise `missing`.
  - Caveat: quarterly EPS doesn't add up exactly because the share count changes; this is the standard approximation.
- **P/E (TTM):** `P_latest / EPS_TTM`.
- **Status rules,** applied in order:
  1. Foreign filer → market cap and P/E "n/a".
  2. Multi-class → market cap and P/E "n/a".
  3. No share count or no TTM EPS → `missing`.
  4. Latest 10-K/10-Q filed more than 200 days ago → values shown with a "stale" badge.
  5. `EPS_TTM ≤ 0` → P/E "n/m".
- **Yahoo fallback** for stocks whose status is foreign filer, multi-class or `missing`:
  - The stats job asks Yahoo (`Ticker.info`, through `providers/yahoo.py`) about every stock with prices, for its sector and industry (§5.3): those that need this fallback when their answer is older than 7 days, the others when it is older than 30. At most 400 a run: fallback stocks first, then never-asked ones, then the oldest. It stores the answer or the error in `provider_fundamentals` (a failed fetch clears the figures and keeps the sector). It stops asking after 10 failures in a row. `jobs.stats --no-fetch` uses only stored answers.
  - Only USD quotes. `market_cap` is Yahoo's, which counts every share class (BRK.B: in B-share equivalents). EPS is `price / trailingPE` when Yahoo gives a P/E, which keeps it per share of this ticker and in dollars, also for ADRs whose `trailingEps` is in the home currency. Without a P/E (losses), `trailingEps` is used only when the financial currency is USD.
  - Each night: `S = market_cap / price at fetch`, times splits since the fetch; market cap `= P_latest · S`; P/E `= P_latest / EPS` (EPS divided by those splits), or "n/m" when `EPS ≤ 0`. An answer more than 30 days older than the latest session is not used.
  - Status becomes `ok`, `negative_eps` or (no EPS) `missing`, with `fundamentals_source = 'yahoo'`. The page shows "Yahoo Finance" under both values, and the tooltip explains the figures and why SEC data couldn't give them.

### 6.3 Analytics section (v1: metrics 1–5)

**Thin sessions:** the provider can be days late with a session's prices (§4.1). A session among the last 60 with prices for fewer than half of the usual number of stocks (the median over those sessions) is left out of every figure of this job, as if the market had been closed: the analytics section, the sector indices, breadth (§6.9). The run lists them (`thin_sessions`), and the next run with the prices computes everything again.

**1. Earnings reaction**
- Events: 8-K filings (not amendments) with item 2.02, placed on session `s` as in §6.1.
- Per event:
  - Reaction `R = TR_s / TR_{s−1} − 1`
  - Market move `R^M = M_s / M_{s−1} − 1`
  - Market-adjusted abnormal return `AR = R − R^M`
- Reported over the last 12 events (at least 4, otherwise "insufficient data"):
  - Mean of R and mean of |R|
  - Mean of AR and mean of |AR|
  - Share of events with R > 0
  - **Earnings-day multiple:** `mean|R| / mean|r_t|` on non-earnings sessions of the last 3 years. "Earnings days move this stock 2.4× more than a normal day."
- Chart: a bar per event showing R, with the S&P move as a marker.
- Foreign filers: "n/a" (no item codes on 6-K filings).

**2. Volatility and beta**
- Volatility: `σ_ann = stdev(ℓ_t over the last 252 sessions) · √252`, shown next to the S&P 500's own `σ_ann`. Requires at least 200 observations.
- Beta, using the last 252 sessions where both the stock and the index have returns:
  - `β = cov(r, r^M) / var(r^M)`
  - Also show correlation `ρ` and `R² = ρ²`: the share of the stock's daily moves explained by the market.
- The two are said apart, as a stock can have a low beta and still swing more than the market. Volatility: "this stock's price swung more than the S&P 500: its volatility was 2.5× the index's" (0.9 to 1.1× is "about as much"). Beta is only sensitivity: "It was less sensitive than average to market moves: when the S&P 500 moved 1%, it tended to move about 0.53% the same way" (below 0.8 less, 0.8 to 1.2 about as, above 1.2 more; under 0.05 either way "barely reacted"; negative "tended to move against the market"). Never "moved less than the market" from beta.
- Note on `/about`: daily-return beta, 1 year, against the price index. Published betas from other providers often use 5 years of monthly returns, so values differ.

**3. Year-to-date return vs sector**
- `Y0` = the last session of the previous calendar year.
- Stock YTD: `TR_latest / TR_Y0 − 1`.
- Shows "n/a" if the stock listed after `Y0`, or if there is no session in the new year yet.
- **Sector index:** equal-weighted, rebalanced daily.
  - `I_t = I_{t−1} · (1 + mean_i r_{i,t})`
  - Constituents on session t are all stocks in the sector, **including ones delisted later**, with prices on t−1 and t. Including future delistings reduces survivorship bias, i.e. flattering the sector by only counting stocks that survived.
  - A stock counts on t only if its median dollar volume (close × volume) over its 63 sessions before t is at least $1 million, with at least 10 of them (`metrics.liquid`). Prices of very small stocks bounce between bid and ask, and an equal-weighted index rebalanced daily would turn the bounces into a steady gain. The YTD percentile still ranks every stock of the sector.
  - A constituent's `r_{i,t}` is excluded when `|r| > 50%` with no split on that date (likely bad data). Exclusions are logged.
- Sector YTD: `I_latest / I_Y0 − 1`.
- Shown:
  - Stock YTD and sector YTD
  - Difference in percentage points
  - The stock's percentile rank of YTD return within the sector
  - A line chart of both, rebased to 100 at `Y0`

**4. Drawdown**
- Over the last 5 years of daily data (or since listing, if shorter): `DD_t = TR_t / max_{u≤t} TR_u − 1`.
- Shown:
  - Maximum drawdown `min_t DD_t` with its peak date and trough date
  - Recovery date: the first t after the trough with `TR_t ≥` the peak, or "not recovered"
  - Current drawdown `DD_latest`
  - An "underwater" area chart of drawdown over time, sampled weekly

**5. Volume spikes vs events**
- For each session t in the last 252 sessions:
  - `z_t = (ln V_t − mean(ln V_{t−60..t−1})) / stdev(ln V_{t−60..t−1})`
  - Requires at least 40 prior sessions.
  - Log volume is used because volume is heavily skewed.
- A **spike** is a session with `z_t ≥ 3`.
- A spike has **nearby news or filings** if an event is placed on session t or t−1 (`explained` in the stored data). Being close in time does not make it the cause, so the page never says a spike is explained.
- Shown:
  - Number of spikes
  - "Spikes with nearby news or filings", as a count ("6 of 6"), with the time window under it
  - A list of spike days with their events: the most telling one, the others behind "See more (n)"

  `web/lib/relevance.ts` ranks a spike's events by fixed rules on their titles, when the page
  renders: a headline that says why the shares moved ("shares are trading lower after …"), a beat or
  a miss, a results report, guidance, the earnings 8-K, other news of the company, 8-Ks about deals,
  directors and the like, analysts' upgrades and downgrades, other filings, commentary (questions,
  transcripts, valuations), round-ups, and headlines that don't name the company. Among equals, the
  spike's own session comes first, then the newest. A headline names the company by its ticker or
  the first words of its name.

  The price chart shows the daily volume (weekly on Max) as semi-transparent grey bars along its bottom fifth; spike sessions are drawn as less transparent orange bars.

**Implementation choices (M6)**, where the definitions above leave room:
- A dividend whose ex-date has no price for the stock is counted on its next priced session.
- Series are aligned on the `^GSPC` sessions. A session where the stock has no price leaves the returns into and out of it missing, rather than spreading the move over the gap.
- Beta, ρ and R² need at least 200 joint observations among the last 252 sessions, like volatility.
- The sector index starts at 100 on the session before its first return (with 0 constituents there).
- Percentile = 100 × (others lower + ½ × others equal) / others, over the sector's other active stocks with a YTD return.
- The earnings-day multiple's normal days are the sessions of the last 3 years (up to the latest) that are not earnings sessions.
- The job stores, per active stock, one `analytics_latest` row: `metrics` (the card numbers and a `status` per card) and `series` (earnings bars, the YTD lines rebased to 100, the weekly drawdown and the spike days). `sector_index` is rewritten in full each run. Rows of delisted stocks are left as they were.

**7. Stocks that move alike (correlations)**
- Daily total returns of every active stock over the last 252 `^GSPC` sessions; a stock needs at least 200 returns there to take part.
- ρ is the Pearson correlation of two stocks' returns over the sessions where both have one (at least 200). All pairs are computed at once with matrix products (`jobs/analytics/correlation.py`).
- Two versions:
  - **raw:** the returns as they are. Most stocks move with the market, so these are mostly positive.
  - **adjusted:** each stock's residuals `e_t = r_t − α − β·r^M_t`, with α and β fitted by least squares over the same window, then correlated in the same way. This finds stocks driven by the same thing beyond the market, and true opposites.
- Only stocks that trade at least $1 million a day (`metrics.liquid`, metric 3) are listed as another stock's peers. Every stock still gets its own lists.
- Per stock: the 10 highest ρ ("moves most like") and the 10 lowest ("moves most against"), most extreme first, for each version. Share classes of one company (same CIK) are not compared. A stock never appears in both lists; with fewer than 20 others, the lists share them out.
- Stored in `analytics_latest.metrics.correlation`: `start`, `end`, `stocks`, and `raw` and `adjusted`, each with `most` and `least` as `[security_id, ticker, ρ, sessions]`. Status `insufficient` when the stock has fewer than 200 returns.
- The whole analytics job takes about 2 minutes and 3.5 GB of memory for 5,000 stocks (measured on synthetic data).

**8. Where the price sits (`jobs/analytics/trend.py`, everyone)**
- From the total-return index rescaled to end at the last close (`px`), over the stock's priced
  sessions; at least 272 are needed (`status: insufficient` otherwise).
- Simple averages of the last 50, 150 and 200 closes; the 200-day's change against its value 21
  sessions earlier.
- 52-week high and low: the highest and lowest `px` of the last 252 sessions; the distance below the
  high and above the low.
- Phase (Weinstein's stages, Minervini's trend template): **up** when px > MA150 > MA200 and the
  MA200 rose over 21 sessions; **down** for the mirror image; else **sideways**. `phase_sessions`
  counts the sessions in a row in that phase; `phase_since` is null when the run covers every
  session that has a 200-day slope.
- 12-month return `px_t / px_{t−252} − 1`; `rs_percentile` = 100 × (others lower + ½ × equal) /
  others over the active stocks with one (`rs_peers`), and `sp500_12m` for the same sessions.
- Series: one point every 5 sessions over the last 252: [date, px, MA50, MA200].
- Stored in `analytics_latest.metrics.trend` and `series.trend`. A card "Where the price sits"
  (`/about#price-trend`) with the chart, the phase sentence and the figures; it says it is not a
  forecast.

### 6.4 Financial ratios (metric 6, M9)

A subsection of the analytics section: accounting ratios from the company's annual reports over its last 4 fiscal years, with the latest quarter and the sector median beside them. Where the other metrics read the stock's price, these read the business behind it.

**Source and scope**
- SEC companyfacts (§2.2), `us-gaap` taxonomy, USD facts only. Facts in another currency are ignored, so the affected ratios show "n/a".
- Foreign filers (20-F, 40-F) report in IFRS, or not in XBRL at all. The whole subsection shows "n/a" for them, with that explanation.
- Ratios describe the company (the CIK), so every share class shows the same values. Per-share values (book value per share, price-to-book) are "n/a" for multi-class stocks, as market cap is (§6.2).

**Periods**
- **Fiscal years:** the period ends (`report_date`) of the company's 4 most recent original 10-K filings, amendments excluded. A 52/53-week year counts as a fiscal year.
- **Labels:** `FY<year of the period end>`, with the end month underneath: "FY2025 · Year to Jun 2025"; the TTM column reads "Latest (TTM) · 12 months to Sep 2026".
- **Year before the window:** purchases (for the days payable) need the inventory at the start of each year. For the oldest year, that value comes from the comparative column of its own 10-K.
- **Latest (TTM):** shown only when a 10-Q was filed after the latest 10-K.
  - Flow items are the trailing twelve months, built exactly like TTM EPS (§6.2): 80–100-day quarters, `Q4 = FY − Q1 − Q2 − Q3` (or `FY − YTD9M`), 4 consecutive quarters.
  - A flow item's quarters may come from different tags: a period takes the first tag in the list that reports it (companies often tag the 10-K `ProfitLoss` and the 10-Qs `NetIncomeLoss`, and the derived Q4 needs both).
  - Balance items are taken at that 10-Q's period end, under the tag the latest 10-K used for the item. 10-Qs often show a combined line where the 10-K has a detailed one (accounts payable and accrued expenses, say); mixing the two would make the columns disagree, so the item is "n/a" in the TTM column instead.
- **Ending balances:** balance items are the closing balances of the period, not the average of opening and closing. This is the textbook convention, and `/about` says so, since some analysts use averages.

**Choosing a value**
- **Flow items** (income statement, cash flow statement): facts lasting 350–380 days, ending within 3 days of the fiscal year end.
- **Balance items:** instant facts dated within 3 days of the period end.
- **Restatements:** the most recently filed fact wins, as for EPS. A year therefore shows the figures as restated in later reports, as they appear in the comparative columns of the latest 10-K.
- **Tags:** each concept has an ordered list of XBRL tags. The first tag with a value for that period wins. The choice is made per period, because companies switch tags between years. The tag used and its filing are stored with the value, and shown in "Show the numbers".
- **Coverage:** these lists are a starting point. M9 measures, per concept, the share of companies with a value, and extends a list where a common tag is missed.

**Concepts and tags**

The table gives each item's main tags. `jobs/financials/concepts.py` is the authoritative list: it adds fallback tags found by the M9 coverage check (for example `RevenuesNetOfInterestExpense` for banks, `InventoryFinishedGoodsNetOfReserves`, `LongTermDebtAndCapitalLeaseObligations`) and building-block concepts stored only to derive an item (`depreciation` + `amortization_intangibles` for `d_and_a`; `−InterestIncomeExpenseNonoperatingNet` for `interest_expense`, flagged "net of interest income"; domestic + foreign pretax income; `StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest` for `equity` when the parent's equity is not tagged, flagged "includes minority interests"; `LongTermDebt` alone for `long_term_debt`, flagged "may include the current portion"). Tags that only approximate their item carry a note, listed under the table.

| Concept | Kind | XBRL tags (`us-gaap`), in order |
|---|---|---|
| `revenue` | flow | `Revenues`, `RevenueFromContractWithCustomerExcludingAssessedTax`, `RevenueFromContractWithCustomerIncludingAssessedTax`, `SalesRevenueNet` |
| `cost_of_revenue` | flow | `CostOfRevenue`, `CostOfGoodsAndServicesSold`, `CostOfGoodsSold` |
| `gross_profit` | flow | `GrossProfit`; else `revenue − cost_of_revenue` |
| `operating_income` | flow | `OperatingIncomeLoss`; else `revenue − CostsAndExpenses`, flagged "revenue minus total costs and expenses" (firms with no operating-income line, such as advisory banks) |
| `interest_expense` | flow | `InterestExpense`, `InterestExpenseNonoperating`, `InterestExpenseDebt`, `InterestAndDebtExpense` |
| `pretax_income` | flow | `IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest`, `IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments` |
| `income_tax` | flow | `IncomeTaxExpenseBenefit` |
| `net_income` | flow | `NetIncomeLoss` (attributable to the parent); else `ProfitLoss`, flagged "includes minority interests" |
| `d_and_a` | flow | `DepreciationDepletionAndAmortization`, `DepreciationAmortizationAndAccretionNet`, `DepreciationAndAmortization` |
| `cfo` | flow | `NetCashProvidedByUsedInOperatingActivities`, `NetCashProvidedByUsedInOperatingActivitiesContinuingOperations` |
| `total_assets` | balance | `Assets` |
| `current_assets` | balance | `AssetsCurrent` |
| `cash` | balance | `CashAndCashEquivalentsAtCarryingValue`, `CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents` |
| `short_term_investments` | balance | `ShortTermInvestments`, `MarketableSecuritiesCurrent`, `AvailableForSaleSecuritiesDebtSecuritiesCurrent`; 0 if none |
| `receivables` | balance | `AccountsReceivableNetCurrent`, `ReceivablesNetCurrent`; else `AccountsReceivableNet` (unclassified balance sheets) |
| `inventory` | balance | `InventoryNet` |
| `total_liabilities` | balance | `Liabilities`; else `LiabilitiesAndStockholdersEquity − StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest` |
| `current_liabilities` | balance | `LiabilitiesCurrent` |
| `long_term_liabilities` | balance | `LiabilitiesNoncurrent`; else `total_liabilities − current_liabilities` |
| `accounts_payable` | balance | `AccountsPayableCurrent`; else `AccountsPayableAndAccruedLiabilitiesCurrent`, flagged "includes accrued liabilities" |
| `short_term_debt` | balance | `DebtCurrent`; else `LongTermDebtCurrent + ShortTermBorrowings + CommercialPaper`, each 0 if missing, as long as one of them is reported |
| `long_term_debt` | balance | `LongTermDebtNoncurrent`; else `LongTermDebt − LongTermDebtCurrent` |
| `equity` | balance | `StockholdersEquity` (attributable to the parent) |
| `shares` | balance | `dei:EntityCommonStockSharesOutstanding` from the same 10-K's cover page, split-adjusted as in §6.2 |

`debt` (interest-bearing debt) = `short_term_debt + long_term_debt`. Lease liabilities are not included. If neither side is reported, `debt` is missing, not 0: a company may have debt it didn't tag.

**Ratios**, per period. Days use 365.

*Profitability*
- Gross margin = `gross_profit / revenue`
- Operating margin (EBIT) = `operating_income / revenue`
- EBITDA margin = `(operating_income + d_and_a) / revenue`
- Net margin = `net_income / revenue`
- Return on assets (ROA) = `net_income / total_assets`
- Return on equity (ROE) = `net_income / equity`
- Book value per share = `equity / shares`
- Price-to-book = `P_latest / book value per share`, in the latest column only (the latest 10-Q if there is one, else FY0)

*Activity*
- Asset turnover = `revenue / total_assets`
- Inventory turnover = `cost_of_revenue / inventory`
- Days inventory outstanding (DIO) = `inventory / cost_of_revenue × 365`
- Receivables turnover = `revenue / receivables`
- Days sales outstanding (DSO) = `receivables / revenue × 365`
- Purchases = `cost_of_revenue − inventory_start + inventory_end`
- Days payable outstanding (DPO) = `accounts_payable / purchases × 365`
- Cash conversion cycle = `DIO + DSO − DPO`

*Financing*
- Debt ratio = `total_liabilities / total_assets`
- Interest-bearing debt ratio = `debt / total_assets`
- Long-term liabilities to equity = `long_term_liabilities / equity`
- Long-term debt to equity = `long_term_debt / equity`
- Average interest rate = `interest_expense / debt`
- Interest coverage = `operating_income / interest_expense`
- Financial leverage = `total_assets / equity`

*Liquidity*
- Current ratio = `current_assets / current_liabilities`
- Quick ratio = `(current_assets − inventory) / current_liabilities`. Inventory counts as 0 when the balance sheet is classified but reports none.
- Cash ratio = `(cash + short_term_investments) / current_liabilities`
- Operating cash flow to current liabilities = `cfo / current_liabilities`

*Solvency*
- Operating cash flow to total liabilities = `cfo / total_liabilities`
- Interest coverage also belongs here; it is shown once, under Financing.

**DuPont decomposition**
- `ROE = net margin × asset turnover × financial leverage`, i.e. `NI/Rev × Rev/A × A/E`. With ending balances this is an exact identity, and a test checks it.
- Shown per fiscal year: the three factors and their product. Readers see whether ROE comes from margins, efficiency or debt.
- "n/a" for a year when any factor is missing, and "n/m" when equity ≤ 0.

**Leverage comparison**
- Return without debt = `(net_income + interest_expense × (1 − τ)) / (equity + debt)`, with the tax rate `τ = income_tax / pretax_income`.
- If `pretax_income ≤ 0`, or `τ` falls outside [0, 1], τ is the 21% US federal statutory rate, flagged in the tooltip.
- Shown per fiscal year beside ROE, as an estimate for that year: "Actual ROE" and "Estimated ROE without debt". It assumes shareholders' money in place of the debt and the interest saved after tax, all else equal; the card says so. When ROE is the higher of the two, borrowing raised the return to shareholders that year; when it is lower, it reduced it.

**Status of each value,** applied in order:
1. Foreign filer → the whole subsection "n/a".
2. No fiscal year found → the subsection shows "Financial statements not available".
3. Latest 10-K filed more than 15 months ago → values shown with a "stale" badge.
4. Unclassified balance sheet (neither `current_assets` nor `current_liabilities` reported, as for most banks, insurers and brokers) → liquidity ratios, DIO, DPO and the cash conversion cycle show "n/a". DSO is still computed when receivables are reported, as receivables turnover is. The tooltip says: "This company doesn't split its balance sheet into current and non-current items (common for banks and insurers)."
5. An input is missing → "n/a", and the tooltip names the missing item ("Inventory not reported").
6. Denominator ≤ 0 → "n/m" (book value per share is a value, not a ratio to equity: negative equity shows a negative book value), with a reason: "negative equity", "no revenue", "no interest expense" or "no inventory". A negative numerator is fine: a loss gives a negative margin.

**Sector comparison**
- For each ratio: the median over the active stocks of the same sector (Appendix A), using each company's FY0 value with an `ok` status.
- A company with several share classes counts once.
- Needs at least 5 values, otherwise "n/a".
- The stock's percentile rank within its sector uses the formula from metric 3.
- No good/bad colors. Whether a high value is good depends on the ratio and the industry, and the site gives no advice (§1).

**Display** (`FinancialRatios`, inside `AnalyticsSection`)
- **Heading:** "Financial ratios", with the subtitle "From annual (10-K) and quarterly (10-Q) reports, in USD, using ending balances".
- **Layout:** five groups (Profitability, Activity, Financing, Liquidity, Solvency), each a table.
  - Rows are ratios.
  - Columns are newest first: "Latest (TTM)" when present, then FY0 back to FY−3, then "Sector median". The sector median cell's tooltip shows the stock's percentile.
  - The five groups share one table, so the columns line up; each group has a heading row.
  - A coloured dot left of each ratio name compares the stock with its sector, using its percentile among the sector's companies in the latest fiscal year (the same one the sector median's tooltip gives). Each ratio in `shared/ratios.json` says which way is better (`"better": "higher"` or `"lower"`). Margins, returns, turnovers, coverage, liquidity and cash-flow ratios: higher. Days, debt ratios, leverage and the average interest rate: lower. Book value per share, price-to-book and days payable outstanding make no judgement and get no dot. Taking the percentile on the better side: the top third is green ("better than most"), the bottom third red ("worse than most"), the middle grey ("about the same"). There is no dot without a sector percentile (fewer than 5 companies). The dot's tooltip and screen-reader label give the percentile, and a line under the table explains the colours.
  - A ratio that is "n/a" in every period is left out, to keep the table readable, and a group left empty goes too. A line under the table names the ratios left out ("Not shown, as <ticker> has no value for them: …"). A ratio with at least one value, or "n/m" anywhere, stays, with "n/a" in its empty cells.
- **Formats:**
  - Margins, returns and rates: percent, 1 decimal.
  - Turnovers and coverage: `1.23×`.
  - Days: `45 days`.
  - Money: compact (`$312.4B`).
- **Help:** each ratio name has a tooltip with its formula and links to `/about#ratios`.
- **DuPont card:** per year, the three factors and ROE, as four small bar charts. A value stands across the zero line from its bar: under a bar that goes up, above one that goes down, so it never meets the bar or the year, and the years are at the bottom, under both. When a chart's values are too wide for their columns (from −100% on, with four years on a phone), they are written as in the phone's ratio table: at most four digits, with the unit beside the title.
- **Leverage card:** "Actual ROE" and "Estimated ROE without debt" as paired bars per year, with one sentence on the latest year and the assumptions under the chart.
- **"Show the numbers":** an expandable statement table with each concept for each period. Each value links to its filing on sec.gov and names its XBRL tag, so anyone can check a ratio against the 10-K.
- **Phones (≤ 760 px):** every column fits, in both tables, from 320 px up. Headings are short ("Latest · Sep 2026", "FY25 · Dec 2025", "Sector median"), the unit (%, $ or days) stands once beside the ratio's name instead of in every cell, multiples lose their "×", and values keep at most four digits (−1717, 13.7, 42K). The sector's name is in the line that explains the dots. If there is still not enough room (enlarged text, or four-digit losses in every period), the table scrolls sideways with the name column and group titles fixed, from the most recent columns on.

**Not included**
- Segment ratios: segment figures are not in SEC's companyfacts data.
- EPS and P/E: already in the key stats (§6.2).

**Implementation**
- `sec` also extracts every tag in the table above from companyfacts, from 10-K and 10-Q filings and their amendments, over the last `FACTS_YEARS` years. It stores each tag under our concept name, with the tag itself, in `fundamental_facts`. The choice between tags is made later, in `financials`.
- `financials` is a new nightly step after `stats`. It needs no network. It rebuilds `financial_statements` (§3.3) for every CIK: one row per fiscal year and one TTM row, each with its values and their sources.
- `analytics` computes the ratios, statuses and sector medians. It stores them in `analytics_latest.metrics.ratios`, and the DuPont and leverage series in `series`.
- **One-time backfill:** `python -m jobs.sec --refetch-facts` marks every CIK as needing facts, so the next `sec` run downloads companyfacts for all of them again. That is about 1,850 requests, roughly 10–30 minutes, since some files are several MB.

### 6.5 Company summary (M10)

Two short paragraphs on the stock page (§5.3), written by Claude for the stock of the day by the `summary` step (§4). One request per pick, about $0.06 with Claude Opus 5.5 (about $2 a month).

**Inputs** (all from our database, plus one SEC document; `jobs/summary/inputs.py`):
- Name, ticker, sector and the SEC's SIC description; the foreign-filer flag.
- Key stats: last close, market cap, P/E (TTM), 52-week range; from analytics, the year-to-date percentile among sector peers and the current drawdown from the 5-year high.
- Price change over 1 month, 3 months and 1 year (21, 63, 252 sessions on the S&P 500 calendar) for the stock (split-adjusted close), its sector index (§6.3) and the S&P 500. A stock listed after the window's start shows "n/a". This lets the model tell a company-specific move from a sector-wide or market-wide one.
- SEC filings of the last 120 days (titles, no amendments, at most 20) and headlines of the last 90 days (date, source, headline; at most 60). Headlines only: never article text (§1).
- The business section of the latest annual report: "Item 1. Business" of a 10-K, or "Item 4. Information on the Company" of a 20-F. It is fetched from sec.gov through the shared SEC client, converted to text (hidden inline-XBRL text dropped), and cut to 12,000 characters at a line end. The table of contents also names the item, so the longest stretch from the item's heading to the next item's heading is taken. A 40-F, or a document where the section is not found, gives no business text; the summary is still written, from the name and industry.

**Request** (`jobs/summary/service.py`): model `claude-opus-5-5`, effort `medium`, a JSON schema with two fields (`business`, `recent`), and the server-side fallback for policy declines. The system prompt asks for:
- Brevity first: many readers are on a phone.
- `business`: one or two sentences, at most 40 words, on products or services and customers or markets.
- `recent`: an array of two or three points, most important first, each one sentence of at most 30 words. The first compares the stock with its sector and the S&P 500 over the most telling period; the others name the main drivers from the filings and headlines given, with when they happened. Stored one point per line; extra points are dropped, and an empty field is an error.
- Rules: use only the facts given; attribute what headlines say and claim nothing beyond them; say so when the data does not explain a move; at most two numbers per point, none beyond those given; no advice, recommendations, targets or forecasts; plain text.

**Storage and reuse:** one `stock_summaries` row per stock and UTC day, with the model, the token counts and what it was written from (`inputs`: headline ids, the annual report's accession number). A summary written in the last 3 days is reused, so the pick guard and a rerun cost nothing. `--tickers` writes new ones for any stock; `--dry-run` prints the prompt without calling the API. The `summary.yml` workflow (run by hand, with a list of tickers) does the same in production, then revalidates the site.

**Failures:** a refusal, an API error or a cut-off reply stores nothing for that stock; the step records it (`partial`) and the page simply has no summary. A failed 10-K download only drops the business text.

### 6.6 Later (not v1)
- **Event study:** cumulative abnormal return over [−5, +5] sessions around filings. The market model `r = α + β r^M` is fitted on the 250 sessions from t−260 to t−11.
- **Return distribution:** a histogram against a normal curve, plus skew, excess kurtosis and the 95% historical VaR (the 5th percentile of daily returns).
- **Monthly returns heatmap** (seasonality).
- Rolling 60-day beta.
- Post-earnings drift.
- Financial ratios for foreign filers, from the `ifrs-full` taxonomy.
- Ratios from average balances (opening + closing) / 2, as an option beside ending balances.

### 6.7 Risk and outlook (members only)
A section on the stock page, after the analytics, for members only. Free visitors on today's pick see a locked teaser listing what it holds, with a link to `/pricing`. `/about` gives every formula and its source.

- **Job:** `python -m jobs.scores` (pure models in `jobs/scores/models.py`), weekly, in the `Weekly` workflow. One `stock_scores` row per active stock (`scores` jsonb, each model with a `status`: `ok`, or why it cannot be computed: `missing`, `financial`, `foreign`, `insufficient`, `negative_fcf`, ...). Rows of stocks no longer active are deleted. The job computes for longer than the five minutes after which Neon suspends an idle database, so a small query goes out every minute meanwhile (`db.keep_awake`; the weekly blog does the same while Claude writes).
- **Inputs:** the FY rows of `financial_statements` (up to 4 years, newest first), the TTM row when present, `key_stats.market_cap`, the beta from `analytics_latest`, and total returns from `daily_prices`. Migration 0025 adds the statement items `retained_earnings`, `ppe_net`, `sga` and `capex` (new XBRL tags), and sets `needs_facts` so the next `sec` run downloads every companyfacts again.
- **Models:**
  - **Bankruptcy risk:** Altman Z (1968) for manufacturers (SIC 2000–3999): safe above 2.99, distress below 1.81. Z″ (Altman, Hartzell and Peck 1995) for the rest: safe above 2.60, distress below 1.10. From FY0.
  - **Financial strength:** Piotroski F (2000), nine tests FY0 against FY1, assets at the start of each year. Strong 7–9, weak 0–3. Any test without its inputs leaves the score out.
  - **Earnings quality:** Beneish M (1999), eight indices; DEPI, SGAI and GMI are 1 when not reported. Flagged above −1.78, shown as "worth a closer look", never as a finding.
  - **Bad days:** over the last 756 sessions (at least 250): historical VaR and CVaR at 95%, the worst day, downside deviation, and the regime (σ of the last 63 sessions over σ of the last 252: calm below 0.8, stressed above 1.25).
  - **Today's volatility** (`jobs/scores/dynamics.py`): GARCH(1,1) (Bollerslev 1986) on the demeaned daily log returns of the last 756 sessions (at least 500), variance targeting, α and β by maximum likelihood on a grid refined three times. Shown in the Bad days card: √(252 h) for the next day against the long-run level, and the half-life ln 0.5 / ln(α + β).
  - **Market sensitivity over time:** a Kalman filter on r = α + βₜ rᴹ + ε with βₜ a random walk; α and var(ε) from the 3-year regression, β₀ from the first 126 sessions, the random walk's variance by maximum likelihood over 21 log-spaced values. Filtered (no look-ahead), one point every 5 sessions with its standard deviation; the 3-year regression beta and the past year's range beside it. Said as sensitivity, like metric 2 ("when the S&P 500 moved 1%, the stock tended to move about 0.20% the same way"), and the likely range may go below 0.
  - **Daily moves:** bins of a round width (0.1%, 0.2%, 0.25%, 0.5%, 1%, …: the one nearest a fifth of a standard deviation) that meet at 0, out to 4 SD each way (the end bins take the rest), the normal curve's expected count per bin, skew, excess kurtosis, days beyond 3 SD against the normal's 0.27%, and the 3 worst and best days.
  - **Factor profile:** percentiles among the stocks with data. Value: earnings, sales, book and FCF over market cap. Quality: gross profit / assets (not for financials), ROA, (CFO − net income) / assets, lower debt / assets. Momentum: total return from 252 to 21 sessions ago. Low volatility: lower 1-year σ. A factor is the mean of its parts' percentiles (at least 2), ranked again.
  - **Reverse DCF:** the yearly FCF growth over 10 years, then 2.5% forever, that makes the DCF equal the enterprise value. FCF = CFO − capex (TTM, else FY0); EV = market cap + debt − cash − short-term investments; discount rate 4.3% + β × 5% (β held in [0.5, 2], 1 if unknown). Solved by bisection in [−50%, +100%]. Not for financials, nor when FCF or EV is not positive.
  - **Trend:** revenue growth, operating and net margin and FCF per fiscal year, compound revenue growth, and whether growth sped up or slowed (latest year more than 2 points from the earlier years' mean).
  - **Stocks that would have balanced it** (`jobs/scores/portfolio.py`, numpy only): a Markowitz (1952) max-Sharpe mix of the stock and four partners. Window: the last 756 S&P 500 sessions (the stock needs 500 returns). Pool: the 300 largest active stocks by market cap with at least 700 returns in the window, one share class per CIK, built once per run; the stock and its other classes are left out. Estimates: daily covariance shrunk with Ledoit-Wolf (2004), means shrunk with Jorion's Bayes-Stein (1986), risk-free 4.3%. Long only, weights sum to 1, the stock ≥ 20%, each partner ≤ 40%: solved over the whole pool by projected gradient ascent, the four heaviest partners kept, then solved again with each partner ≥ 5%. When no mix beats cash, the minimum-variance weights instead (`status: min_variance`). Stored: the five rows (weight, past yearly return, volatility, correlation with the stock), the mix's and the stock's past return, volatility and Sharpe (in sample, rebalanced daily), and 25 points of the five stocks' efficient frontier (short sales allowed, closed form). Shown as past diversification with a hindsight caveat, never as a suggestion to buy.
  - **P/E against its history** (`jobs/scores/valuation.py`): the P/E at each month end of the
    last 5 years, from the month-end close (split-adjusted) and the sum of the four latest
    consecutive quarters of diluted EPS (basic when diluted is missing) known by then. A quarter is
    known 45 days after it ends, 75 days when it is a fourth quarter derived from the 10-K; the
    latest must be within 200 days. Months with a loss have no P/E (`negative_months`). At least 24
    months (`insufficient`). Stored: the monthly points, the trailing EPS with the date of each
    change (`eps`, so the website draws the P/E of every session from its own closes), median, 10th
    and 90th percentiles, low, high, today's P/E from the last close and the current TTM EPS, its percentile (lower months +
    ½ equal), and the median `key_stats.pe_ttm` of the sector's stocks with a positive one (at least
    5). Statuses `negative_eps`, `stale`, `foreign`, `multi_class` (share classes, or a CIK with
    several active tickers), `missing`. Bolten (*Stock Market Cycles*, 2000) on the multiple.
- **Advanced analytics** (`jobs/scores/advanced.py`; `AdvancedAnalytics.tsx`): three professional tools in a fold at the end of the section, closed until the reader opens it. Each card says what the tool does, then what it says of this stock, in words for someone who has never met it (`web/lib/advanced.ts`), then the figures. All over the last 756 sessions, at least 500, on total returns; risk-free 4.3%.
  - **Sortino ratio** (Sortino and Price 1994): yearly return above cash over the downside deviation below the cash rate, with the Sharpe ratio beside it (the same one as in the balance card). The stock beside the S&P 500 over the same sessions; ratios less than 0.1 apart are said to be about the same.
  - **Calmar ratio** (Young 1991): compound yearly return over the largest drop of the same 3 years, with the drop's dates and the day the old high came back. The stock beside the S&P 500. Both ratios say that the index leaves out dividends, which makes its figures slightly low.
  - **Fama-French five factors** (2015): the stock's daily return above Treasury bills regressed on market, size, value, profitability and investment, over the last 756 sessions the factors cover (§2.8). Newey-West standard errors (5 lags). Each exposure as a dot with its 95% range on a scale from −2 to 2, and the kind of stock it has moved like; "No clear link" when the range holds 0 or the exposure is under 0.1. In words: the kind of company it has moved like, from the clear links alone, then R², and alpha per year with its range, said to be too uncertain to tell from luck unless the range leaves 0 out (and then that 1 stock in 20 looks so by chance). Statuses: `missing` until factor returns are stored, `insufficient`.
- **Charts** (`RiskCharts.tsx`, on `components/chart/`): the four charts look and work like the price
  chart (§5.3): the full width of their column, 300 px high (240 on phones), the axis on the right,
  hairlines across only, 12 px text at its real size, a dashed crosshair with its values on the
  axes, and above the chart a reading that follows it (at rest: the latest value, the typical day,
  the mix).
  - Market sensitivity and P/E use the price chart's own engine and options (`chart/theme.ts`,
    `HistoryChart`): a line, a shaded range with thin edges behind it (the beta's 95% range; the
    P/E's 10th to 90th percentiles) and dotted levels named where the line leaves room (the market's
    1 and the 3-year regression; the median). The P/E line has one point per session; it breaks
    where the last 12 months are a loss, and leaves the chart at the top above 1.4 times the 90th
    percentile. Scores without `eps`, or whose `eps` no longer fits the closes (a split), show the
    month ends.
  - Daily moves and the balance chart are drawn as SVG at the size they take (`chart/Plot.tsx`): red
    bars for down days and green for up days, the smooth normal curve and lines at ±3 SD; and the
    stocks, the mix and the best mixes by volatility (across, not from 0) and return (up), with
    names placed so that they do not overlap (`lib/labels.ts`).
- **Not advice:** the section shows measurements and what the price implies. No buy or sell rating, score out of 100, price target or forecast. It says so under its title.
- **Statuses:** financial companies (SIC 6000–6799) get `financial` for Altman, Beneish and the DCF; foreign filers get `foreign` for every statement-based model.

### 6.8 Insider trades (everyone)
The open-market trades that a company's officers, directors and 10% owners reported on SEC Form 4, shown on every stock page (`InsiderTrades`, §5.3). Public records, shown as filed; `/about#insiders` explains them and `/privacy` mentions them.

- **Listing:** the `sec` job keeps, from each submissions file, the filings with form `4` (not `4/A`) accepted in the last 365 days whose `primaryDocument` is XML, as `insider_filings` rows (`ON CONFLICT DO NOTHING`; `document` is the file name without the XSL folder).
- **Reading:** `python -m jobs.insiders` (`--limit`, `--max-minutes`) downloads each pending document from `https://www.sec.gov/Archives/edgar/data/<cik>/<accession without dashes>/<document>` through the shared SEC client, newest first, and parses it (`jobs/insiders/parse.py`, ElementTree). A 404 or unparsable XML marks the filing read with its error; other errors leave it pending for the next night. A report whose issuer CIK is not the filer's (an insider of one company filing about another) is marked `other issuer` and stores no trades. Filings older than 400 days are deleted with their trades.
- **Kept:** non-derivative rows with transaction code `P` (open-market purchase) or `S` (open-market sale) only. Owner: the first reporting owner's name as filed, plus "and N other(s)" when several. Role: the officer title, then Director, 10% owner, Other. `planned`: the 10b5-1 checkbox (`aff10b5One`) or a footnote mentioning 10b5-1. `after_exercise`: a sale in a report that also exercises options (code M or X).
- **Shown:** the last 365 days for the stock's CIK, newest first (at most 200). The sentence counts distinct insiders and sums shares × price: "In the last 12 months, 2 insiders bought $1.5M of shares; 3 insiders sold $15.0M ($5.0M under pre-arranged plans; $9.3M right after exercising options)." A note says sales have many motives, purchases are rarer and more telling (Lakonishok and Lee 2001; Cohen, Malloy and Pomorski 2012), and that this is not advice.

### 6.9 Market breadth (everyone)
Computed by the `analytics` job (`jobs/analytics/trend.py`) over every stock with prices, delisted
ones included on the sessions they traded, from the total-return index, for the last 260 `^GSPC`
sessions. One `market_breadth` row per session where at least one stock traded; the job replaces
the rows from the first of those sessions in the same transaction as `analytics_latest`.
- Sessions with too few prices are left out (§6.3, "Thin sessions").
- `stocks`: stocks with a close that session.
- `n50`, `above50`, `n200`, `above200`: stocks with a close on each of the last 50 (200) sessions, and those whose
  close is above their simple average of the last 50 (200) closes.
- `n_hl`, `new_highs`, `new_lows`: stocks with at least 200 closes among the last 252, and those whose
  close is the highest (lowest) of them.
- `advancers`, `decliners`, `unchanged`: the sign of the day's total return; a move above 50% either
  way is taken as bad data and not counted.
- Connors and Alvarez (*How Markets Really Work*, 2012) for the measures; `/about#breadth`.

---

## 7. Testing strategy

### 7.1 Python jobs (pytest)
- **No network in tests.**
  - Providers are injected.
  - Tests use `FakePriceProvider`, `FakeNewsProvider` and a fake SEC client that serve recorded data from `jobs/tests/fixtures/`.
- **Parsing:**
  - `otherlisted.txt` fixtures with tricky rows: preferreds, warrants, units, rights, test issues, ETFs, closed-end funds, SPACs, REITs, share classes and the footer line.
  - A golden classification file, i.e. a saved expected output that every run must match.
- **Mapping:**
  - Ticker conversion (BRK.B ↔ BRK-B).
  - CIK mapping.
  - Rename detection.
  - Universe diffs: added, removed, renamed.
- **SEC:**
  - Fixtures for KO (normal), a 20-F filer, a 40-F filer and BRK (multi-class).
  - Item-2.02 detection.
  - TTM EPS, including deriving Q4 and restatements.
  - Split adjustment of shares and EPS.
  - Financial ratios (M9), with fixtures for:
    - KO (a typical company)
    - a retailer whose fiscal year ends in January
    - JPM (unclassified balance sheet)
    - a company with negative equity
    - a company that switched revenue tags between years
    - a restated year
    - a TTM column with a derived Q4
- **Placement:** session-date assignment across daylight-saving changes, holidays, weekends and 15:59/16:00 ET boundaries.
- **Analytics:** every formula in §6 is checked against small hand-computed datasets, plus one spreadsheet-verified KO case, with tolerance 1e-9 for exact formulas.
- **Picks:**
  - Simulating 400 days produces no repeat within 365 days and only eligible stocks.
  - Picks are deterministic.
  - The fallback matches `shared/fallback_vectors.json`.
- **Retries:** a provider that fails twice then succeeds; a stock that always fails is recorded and retried the next night.
- **Late prices:** a session the daily history lacks is rebuilt from hourly prices, then replaced; the analytics and the market page leave out a session with too few prices.

### 7.2 Integration (pytest + Docker Postgres)
- Each test runs against a fresh database with migrations applied.
- Each job runs end to end with fake providers, including two consecutive "nights".
- The schema test asserts that `news_articles` has no body or summary column.

### 7.3 Website (Vitest + Playwright)
- **Vitest:**
  - Event grouping into dots (per day and per week)
  - Number formatting
  - Fallback hash (same vectors file as the Python tests)
  - Search ranking
- **Playwright,** against a seeded test database:
  - The login gate blocks pages and the cookie grants access.
  - `/stock/KO` renders the chart, stats, analytics, links and footer.
  - Clicking a grouped dot opens a popover with N items.
  - Range buttons change the visible range.
  - Typing "coca" in search suggests KO.
  - An old ticker redirects to the current one.
  - Screenshots at 1280 px and 390 px (phone) widths, saved to `web/e2e/screenshots/`.

### 7.4 Live smoke tests (`pytest -m live`, manual only)
- Fetch KO from Yahoo, SEC and Finnhub, and check response shapes.
- Run before upgrading `yfinance`, and occasionally to catch provider format changes.

### 7.5 Continuous integration (CI)
`.github/workflows/ci.yml` runs on every push, with Postgres as a service container:
- Every workflow only reads the repository, and pins each outside action to an exact commit (its
  version is in the comment): a tag can be moved to other code. To update one, change both.
- Python: ruff (lint), mypy (type checks), pytest
- Website: eslint, the TypeScript type check (`tsc`), vitest, playwright

---

## 8. Milestone plan

**Every milestone is done only when:**
- All tests pass, and the command output is shown.
- UI milestones include screenshots, desktop and phone.
- The work is committed to git.

### M1 — Repo setup and ticker universe
- **Build:**
  - The monorepo (`web/`, `jobs/`, `db/`, `shared/`).
  - `docker-compose.yml` with a Postgres service.
  - The migrations runner and first migrations.
  - `.env.example` and `.gitignore`.
  - The CI workflow, with Python steps only for now.
  - The `universe` job: download, classify, CIK map, diff and changes log.
- **See:** `uv run python -m jobs.universe` prints counts: rows read and kept per exchange, and excluded by reason. It also writes `reports/universe_classification.csv` for you to review.
- **Acceptance:**
  1. The kept count is plausible, roughly 1,500–2,500 for the NYSE and 3,000–3,300 for Nasdaq. Spot checks agree with you: KO, BRK.A and BRK.B, and a REIT are kept; a preferred, a unit, a warrant and a closed-end fund are excluded.
  2. Re-running with a fixture that removes one row and adds another logs one `removed` and one `added`. The removed stock is `is_active = false`, still present, with `delisted_on` set.
  3. More than 95% of kept stocks have a CIK, and unmapped ones are listed.
  4. Tests pass in CI.

### M2 — Price backfill and nightly updates
- **Build:**
  - `PriceProvider` and `YahooPriceProvider`.
  - The `prices backfill` and `prices nightly` jobs.
  - Actions and split refetch, `^GSPC`, the weekly compaction job, retries, `price_fetch_status` and price health checks.
- **See:** `uv run python -m jobs.inspect KO` prints the last 10 sessions, recent dividends and splits, and history coverage.
- **Acceptance:**
  1. The backfill completes for the whole universe, run from your computer. Re-running it is a no-op.
  2. KO's last 5 closes match Yahoo's website.
  3. The nightly run fetches only recent days, finishing in well under 30 minutes for the universe.
  4. A simulated failure is recorded and retried the next "night".
  5. A simulated new split triggers a full refetch.
  6. The database size report fits the §3.6 budget.
  7. **Early warning on cloud blocking:** one manual GitHub Actions run of `prices nightly` for 50 tickers succeeds (or we learn now that Yahoo blocks it, not in M8).

### M3 — One complete stock page (KO)
- **Build:**
  - The Next.js app, password gate and `/stock/KO`.
  - Header, chart with ranges, key stats from price data (market cap and P/E show "coming in M4"), an empty links block and the footer.
  - Responsive layout.
- **See:** `npm run dev` → log in → `/stock/KO`.
- **Acceptance:**
  1. Without the cookie, every page redirects to `/login`.
  2. All 7 ranges work, and Max shows weekly data.
  3. The 52-week high/low and volumes match `jobs.inspect`.
  4. Lighthouse (Google's page-quality audit tool) scores at least 90 for mobile accessibility.
  5. Playwright tests pass, with desktop and phone screenshots.

### M4 — SEC yellow dots and fundamentals
- **Build:**
  - The `sec` job (submissions and companyfacts), `filings` and `fundamental_facts`.
  - SIC → sector mapping, foreign/multi-class detection and SPAC exclusion via SIC 6770.
  - The `stats` job, yellow dots with grouping and popover, and the `EventLinks` list.
- **Acceptance:**
  1. KO shows its 10-K, 10-Q and 8-K dots. Item 2.02 8-Ks are labelled "Earnings release".
  2. KO's market cap is within 2% of a public reference for the same date, and P/E within 5% (manual check, recorded in the commit message).
  3. A 20-F filer and BRK.B show "n/a" with the right tooltip.
  4. The rate limiter is verified at 5 requests/second or less, and every request carries the User-Agent header.
  5. Screenshots show a grouped dot's popover open.

### M5 — Stock of the day and search
- **Build:**
  - The `pick` job and `pick-guard`.
  - The fallback in Python and TypeScript with the shared test vectors.
  - The homepage, `/past-picks`, `/api/search` and `SearchBox`.
  - Ticker redirects and delisted banners.
- **Acceptance:**
  1. A 400-day simulation has no repeats and only eligible picks.
  2. Deleting today's row makes the homepage show the fallback pick, and the next `pick` run stores exactly that stock with `method = 'fallback_hash'`.
  3. "coca", "KO" and "berk" each return the expected top result.
  4. A delisted stock is reachable and bannered.
  5. Screenshots of the homepage and the open autocomplete.

### M6 — Analytics section
- **Build:**
  - The `analytics` job (metrics 1–5 and `sector_index`).
  - `AnalyticsSection` cards and charts.
  - The `/about` methodology page.
- **Acceptance:**
  1. Every formula has a passing hand-computed test.
  2. The KO numbers are reviewed by you for plausibility. For example, KO's beta should be well below 1, since it's a defensive stock.
  3. The analytics job runs for the whole universe in under 10 minutes.
  4. Screenshots of the analytics section and `/about`.

### M7 — News red dots
- **Build:**
  - `NewsProvider` and `FinnhubNewsProvider`.
  - The `news` job, nightly plus rolling backfill.
  - Red dots, combined grouping, and news in `EventLinks`.
- **Acceptance:**
  1. KO shows red dots across the last year.
  2. The cap of 5 articles per day and the de-duplication work.
  3. The schema test shows no article text is stored.
  4. Throttling stays at 50 requests/minute or less, and a 429 response is retried.
  5. Screenshot of a day with both red and yellow dots.

### M8 — Deployment, scheduling and failure alerts
- **Build:**
  - The Neon project with `web_ro` and `jobs_rw` roles, and a restore of the local database to it.
  - The Vercel project and its environment variables.
  - The `nightly`, `pick-guard` and `weekly` workflows with GitHub Secrets.
  - The revalidation endpoint, `job_runs` summaries and noindex.
- **Acceptance:**
  1. The live `*.vercel.app` URL works behind the password on desktop and phone.
  2. One full scheduled nightly run succeeds end to end, and the next morning the homepage shows the new pick.
  3. A deliberately broken secret makes the workflow fail, and you receive GitHub's failure email.
  4. The website's database role cannot write; a test insert is rejected.
  5. Monthly cost: $0.

### M9 — Financial ratios
- **Build:**
  - A migration: the `tag` column and the new concepts in `fundamental_facts`, and the `financial_statements` table.
  - Fact extraction in `sec` for every tag in §6.4, and `--refetch-facts` for the one-time backfill.
  - The `financials` job and its nightly step.
  - Metric 6 in `analytics`: ratios, statuses, DuPont, leverage comparison and sector medians.
  - The `FinancialRatios` subsection, "Show the numbers", and `/about#ratios`.
  - The health check's storage threshold tied to the Neon plan (§3.6).
- **See:** `uv run python -m jobs.inspect KO` also prints KO's statement items and ratios per fiscal year, with the XBRL tag used for each item.
- **Acceptance:**
  1. Every ratio has a passing hand-computed test, and a test checks the DuPont identity.
  2. A coverage report gives, per concept and per ratio, the share of active non-foreign companies with an FY0 value. Revenue, net income, total assets, total liabilities and equity reach at least 90%. Companies still missing one are listed.
  3. Estée Lauder (EL), FY2023–FY2025: the current ratio, debt ratio, ROA, ROE, net margin, gross margin, asset turnover, interest coverage and DSO are within 1% of a hand computation from its 10-K statements. Larger gaps are explained, for example items grouped differently in a condensed statement.
  4. JPM shows liquidity ratios as "n/a" with the unclassified-balance-sheet tooltip. A company with negative equity shows ROE "n/m".
  5. The database size is measured after the backfill, §3.6 is updated, and the Neon plan is chosen.
  6. Screenshots of the subsection on desktop and phone, and of `/about#ratios`.


### M10 — Company summary
- **Build:**
  - A migration: the `stock_summaries` table.
  - The `summary` job (§6.5): inputs from the database, the annual report's business section from sec.gov, one Claude request, and its nightly step; the pick guard runs it too.
  - The `StockSummary` section between the chart and the key stats.
- **See:** `uv run --project jobs python -m jobs.summary --tickers KO --dry-run` prints the prompt; without `--dry-run` (and with `ANTHROPIC_API_KEY`) it writes KO's summary.
- **Acceptance:**
  1. Tests, without network: the business section of a 10-K and a 20-F, the facts block (moves against the sector and the S&P 500, the 90-day headline window), reuse within 3 days, a refusal storing nothing, a failed 10-K download still writing.
  2. The page shows the section only when a summary exists, labelled as AI-written, and still loads before the migration has run.
  3. Screenshots of the section on desktop and phone (fake seeded text).

### M12 — Public demo
- **Build:** §5.5: `jobs.demo`, the `Demo` workflow, demo mode in the website.
- **See:** `python -m jobs.demo` with `DEMO_DATABASE_URL`, then the site with `DEMO_MODE=1` and
  `WEB_DATABASE_URL` on that database.
- **Acceptance:**
  1. Tests, without network: later builds only add days; six sectors of six; sane prices; a full
     build gives every stock key stats, analytics and a summary, and picks for today and
     tomorrow; a database with a real stock and the real URL are refused.
  2. The website's demo switches are unit-tested (robots.txt, the site address).
  3. Screenshots of the demo's home on desktop and phone, a stock page and `/about#demo`.

### M13 — Accounts and paid access
- **Build:** §5.6: migration 0011, the `web_app` role, Neon Auth sign-in, the paywall, Stripe
  checkout, portal and webhook, `/account`, `/pricing`, `/admin`.
- **Acceptance:**
  1. Unit tests: the access rules, the Stripe event mapping, offline webhook signatures, the signed
     test cookie.
  2. e2e (fake sign-in and Stripe): a free visitor sees today's stock and a paywall elsewhere, no
     search, no past picks; a member sees everything; sign up while closed → waiting list → admin
     invite → checkout → member → cancel → free; an admin grants free access; `/admin` is 404 for
     others.
  3. Screenshots on desktop and phone: paywall, pricing, account (waiting and member), admin.

### M14 — Weekly blog
- **Build:** §5.7: migration 0012, `jobs.blog` in the `Weekly` workflow, `/blog`,
  `/blog/<slug>`, `/admin/articles`.
- **Acceptance:**
  1. Tests, without network: the week's facts (sessions, sector and market moves, picks, movers
     over $2 billion, the week's headlines only); one draft a week, `--force`, never over a
     published article; a failed reply stores nothing; the reply cleaner; the Markdown renderer
     never outputs HTML or unsafe links.
  2. e2e: free visitors read a published article and never a draft; an admin opens the weekly
     draft; an admin writes, publishes, unpublishes and deletes an article.
  3. Screenshots on desktop and phone: the blog, an article, the editor.

### M15 — Launch basics
- **Build:** password reset and email verification (§5.6), rate limits (migration 0013), the
  legal pages and indexing switch with the sitemap (§5.8), Sentry (§5.9).
- **Acceptance:**
  1. Unit tests: rate-limit keys (IP choice, windows, hashing), the fake verified user, legal
     settings, robots for private, demo and public, the sitemap for all three.
  2. e2e: reset by code (wrong code refused, then success); an invited, unconfirmed user cannot
     check out until the code is entered; legal pages from the footer and the sign-up consent
     line; search 429 after 60 a minute from one address and not for another; the sign-in form
     says "Too many tries" after 10; the private sitemap is empty.
  3. Screenshots on desktop and phone: reset, verification, disclaimer, privacy.

---

## Appendix A — SIC → sector mapping (initial seed; overrides allowed)

The sector names are our own, chosen to avoid implying GICS, which is S&P/MSCI's licensed sector classification.

| SIC range | Sector |
|---|---|
| 0100–0999 | Consumer Staples |
| 1000–1299, 1400–1499 | Materials |
| 1300–1399 | Energy |
| 1500–1799 | Industrials |
| 2000–2199 | Consumer Staples |
| 2200–2399 | Consumer Discretionary |
| 2400–2699 | Materials |
| 2700–2799 | Communication Services |
| 2800–2829, 2850–2899 | Materials |
| 2830–2836 | Health Care |
| 2840–2844 | Consumer Staples |
| 2900–2999 | Energy |
| 3000–3399 | Materials |
| 3400–3569, 3580–3599 | Industrials |
| 3570–3579, 3600–3699 (except 3630–3639) | Technology |
| 3630–3639 | Consumer Discretionary |
| 3710–3716 | Consumer Discretionary |
| 3717–3799 | Industrials |
| 3800–3840, 3852–3899 | Technology |
| 3841–3851 | Health Care |
| 3900–3999 | Consumer Discretionary |
| 4000–4799 | Industrials |
| 4800–4899 | Communication Services |
| 4900–4999 | Utilities |
| 5000–5199 | Industrials |
| 5200–5999 (except 5400–5499, 5912) | Consumer Discretionary |
| 5400–5499, 5912 | Consumer Staples |
| 6000–6499, 6700–6797, 6799 | Financials |
| 6500–6553, 6798 | Real Estate |
| 7000–7099 | Consumer Discretionary |
| 7370–7379 | Technology |
| 7800–7999 | Communication Services |
| 8000–8099 | Health Care |
| other 7000–8999 | Industrials |
| 9100–9999 or missing | Unclassified (excluded from sector indices) |

## Appendix B — Environment variables (`.env.example`)

```
DATABASE_URL=postgres://jobs_rw:...@localhost:5432/tickerday      # jobs
WEB_DATABASE_URL=postgres://web_ro:...@localhost:5432/tickerday   # website (read-only)
SITE_PASSWORD=
SESSION_SECRET=            # random 32+ bytes
REVALIDATE_SECRET=
SEC_USER_AGENT="TickerOfTheDay your-email@example.com"
FINNHUB_API_KEY=
ANTHROPIC_API_KEY=         # jobs only (M10); empty locally
DEMO_DATABASE_URL=         # the public demo's own database (§5.5)
DEMO_MODE=                 # 1 only on the demo's Vercel project
ACCOUNTS_DATABASE_URL=     # website, account tables only (web_app, §5.6)
NEON_AUTH_BASE_URL=        # Neon Auth; empty = accounts off
NEON_AUTH_COOKIE_SECRET=
GOOGLE_SIGN_IN=            # 1 shows "Continue with Google" (§5.6); its keys live in Neon
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_ID=
PLAN_PRICE_LABEL=          # e.g. "$9 a month"
ADMIN_EMAILS=
PUBLIC_SITE=               # 1 at launch: no shared password, indexable
RATE_LIMIT_AUTH= / RATE_LIMIT_SEARCH=  # per IP a minute (defaults 10 / 60)
RATE_LIMIT_VOTE= / RATE_LIMIT_BOARD= / RATE_LIMIT_WATCH=   # per IP a minute (defaults 20 / 30 / 60)
LEADERBOARD_MIN_VOTES= / PROFILE_SECTOR_MIN=  # §5.11 (defaults 10 / 5)
LEGAL_NAME= / CONTACT_EMAIL= / LEGAL_JURISDICTION=  # legal pages (§5.8)
NEXT_PUBLIC_SENTRY_DSN= / SENTRY_DSN=  # error tracking (§5.9); empty = off
SENTRY_ORG= / SENTRY_PROJECT= / SENTRY_AUTH_TOKEN=  # optional source-map upload
AUTH_FAKE= / STRIPE_FAKE=  # e2e only; refused on Vercel
```
