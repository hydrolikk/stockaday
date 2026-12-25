-- Deterministic e2e data (fake prices; never real market data, the repo is public).
-- KO: weekly bars 1962-01-05 .. 2021-11-05, daily bars 2021-11-08 .. 2026-12-11 (weekdays).
-- META: renamed from FB on 2022-06-09, on Nasdaq (the others: NYSE). OLDCO: delisted 2025-06-30.
-- M6: a moving S&P 500, KO volume spikes and dividends for the analytics cards.
-- M4: fake SEC filings and XBRL facts for KO; BRK.A/BRK.B (one CIK, multi-class) and FRGN
-- (a 20-F filer) for the "n/a" cases. key_stats is then computed by the real jobs.stats.
INSERT INTO securities (security_id, ticker, name, cik, sector, first_listed_seen) VALUES
  (1, 'KO', 'Coca-Cola Company (The) Common Stock', 21344, 'Consumer Staples', '2026-12-01'),
  (2, 'META', 'Example Platforms Inc. - Class A Common Stock', NULL, 'Communication Services', '2026-12-01'),
  (3, 'OLDCO', 'Old Company Inc. Common Stock', NULL, 'Industrials', '2025-01-02'),
  (4, 'BRK.A', 'Berkshire Hathaway Inc. Common Stock', 1067983, 'Financials', '2026-12-01'),
  (5, 'BRK.B', 'Berkshire Hathaway Inc. New Common Stock', 1067983, 'Financials', '2026-12-01'),
  (6, 'FRGN', 'Foreign Example Ltd. American Depositary Shares', 9000003, 'Technology', '2026-12-01'),
  (7, 'KOF', 'Coca-Cola Femsa S.A.B. de C.V. American Depositary Shares', NULL, 'Consumer Staples', '2026-12-01');
UPDATE securities SET is_active = false, delisted_on = '2025-06-30' WHERE security_id = 3;
UPDATE securities SET is_multi_class = true WHERE security_id IN (4, 5);
UPDATE securities SET is_foreign_filer = true WHERE security_id = 6;
UPDATE securities SET exchange = 'Nasdaq' WHERE security_id = 2;
SELECT setval('securities_security_id_seq', 7);

INSERT INTO ticker_history (security_id, ticker, valid_from, valid_to) VALUES
  (2, 'FB', '2012-05-18', '2022-06-08'),
  (2, 'META', '2022-06-09', NULL);

-- Daily: close follows a slow sine plus trend; highs/lows +-1; volume varies by weekday.
INSERT INTO daily_prices (security_id, session_date, open, high, low, close, volume)
SELECT s.id, d::date,
       c, c + 1, c - 1, c,
       (10000000 + 1000000 * extract(isodow FROM d)::int)
FROM (VALUES (1, '2021-11-08'::date, '2026-12-11'::date),
             (2, '2021-11-08'::date, '2026-12-11'::date),
             (3, '2024-01-02'::date, '2025-06-27'::date),
             (4, '2025-11-03'::date, '2026-12-11'::date),
             (5, '2025-11-03'::date, '2026-12-11'::date),
             (6, '2025-11-03'::date, '2026-12-11'::date),
             (7, '2021-11-08'::date, '2026-12-11'::date)) AS s(id, first, last)
CROSS JOIN LATERAL generate_series(s.first, s.last, interval '1 day') AS d
CROSS JOIN LATERAL (SELECT round((60 + 10 * sin((d::date - '2021-11-08')::float / 40)
                                 + (d::date - '2021-11-08')::float / 100)::numeric, 2)::real AS c) AS p
WHERE extract(isodow FROM d) < 6;

-- The S&P 500 index defines the sessions (the pick's "price in the last 5 sessions" rule).
-- M6: it wiggles (trend + slow wave + day-to-day noise from fast sines) so beta is defined.
INSERT INTO benchmark_prices (symbol, session_date, close)
SELECT '^GSPC', d::date,
       round((4000 * exp(0.0002 * n + 0.05 * sin(n / 37.0)
                         + 0.008 * sin(n * 2.3) + 0.006 * sin(n * 5.1 + 1)))::numeric, 2)
FROM generate_series('2021-11-08'::date, '2026-12-11'::date, interval '1 day') AS d
CROSS JOIN LATERAL (SELECT (d::date - '2021-11-08')::float AS n) AS k
WHERE extract(isodow FROM d) < 6;

-- M6 analytics: KO moves with the market's day-to-day noise at about 0.6x plus noise of its
-- own; KOF (its only sector peer) with other noise. Small moves (a few %), so the fixed points
-- below still hold.
UPDATE daily_prices SET
  close = round((close * exp(0.6 * (0.008 * sin(n * 2.3) + 0.006 * sin(n * 5.1 + 1))
                             + 0.007 * sin(n * 3.7 + 2)))::numeric, 2)
FROM (SELECT session_date AS sd, (session_date - '2021-11-08')::float AS n FROM benchmark_prices) k
WHERE security_id = 1 AND session_date = k.sd;
UPDATE daily_prices SET
  close = round((close * exp(1.1 * (0.008 * sin(n * 2.3)) + 0.009 * sin(n * 4.4 + 0.5)
                             - n / 4000))::numeric, 2)
FROM (SELECT session_date AS sd, (session_date - '2021-11-08')::float AS n FROM benchmark_prices) k
WHERE security_id = 7 AND session_date = k.sd;
UPDATE daily_prices SET open = close, high = close + 1, low = close - 1 WHERE security_id = 7;
-- KO opens at the previous close, so the candlestick view has bodies; wicks 0.4 beyond them.
UPDATE daily_prices d SET open = p.prev, high = greatest(p.prev, d.close) + 0.4,
                          low = least(p.prev, d.close) - 0.4
FROM (SELECT session_date, coalesce(lag(close) OVER (ORDER BY session_date), close) AS prev
      FROM daily_prices WHERE security_id = 1) p
WHERE d.security_id = 1 AND d.session_date = p.session_date;
-- Volume spikes: KO trades 30M shares on each earnings day of the last year (explained by the
-- 8-K) and 28M on 15 Jun 2026, a day without a filing (unexplained).
UPDATE daily_prices SET volume = 30000000
  WHERE security_id = 1 AND session_date IN ('2026-01-27', '2026-04-27', '2026-07-27', '2026-10-27');
UPDATE daily_prices SET volume = 28000000 WHERE security_id = 1 AND session_date = '2026-06-15';
-- Quarterly KO dividends (so total return differs from price).
INSERT INTO corporate_actions (security_id, ex_date, action, value)
SELECT 1, d::date + CASE extract(isodow FROM d) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END, 'dividend', 0.5
FROM generate_series('2021-12-14'::date, '2026-11-14'::date, interval '3 months') AS d;

-- Search ranks ties by dollar volume: like the real ones, BRK.A and KOF trade far less than
-- BRK.B and KO.
UPDATE daily_prices SET volume = 300 WHERE security_id = 4;
UPDATE daily_prices SET volume = volume / 20 WHERE security_id = 7;

-- Fixed points the tests assert on: the last two sessions and the 52-week extremes.
UPDATE daily_prices SET close = 94.18, open = 94.93, high = 95.65, low = 94.13, volume = 15074500
  WHERE security_id = 1 AND session_date = '2026-12-11';
UPDATE daily_prices SET close = 95.18 WHERE security_id = 1 AND session_date = '2026-12-10';
UPDATE daily_prices SET close = 85.00 WHERE security_id = 1 AND session_date = '2026-12-09'; -- past pick of 10 Dec
UPDATE daily_prices SET high = 120.50 WHERE security_id = 1 AND session_date = '2026-03-02';
UPDATE daily_prices SET low = 40.25 WHERE security_id = 1 AND session_date = '2026-07-15';
-- Outside the 52-week window: must not count.
UPDATE daily_prices SET high = 999, low = 1 WHERE security_id = 1 AND session_date = '2025-12-10';

INSERT INTO weekly_prices (security_id, week_end, open, high, low, close, volume)
SELECT 1, w::date, c, c + 1, c - 1, c, 50000000
FROM generate_series('1962-01-05'::date, '2021-11-05'::date, interval '7 days') AS w
CROSS JOIN LATERAL (SELECT (1 + (w::date - '1962-01-05')::float / 365)::real AS c) AS p;

-- SEC filings for KO (fake accession numbers). Each quarter: an earnings 8-K at 06:58 ET
-- (plotted that day) and a 10-Q/10-K the next day at 16:30 ET (after the close: plotted on
-- the following session).
INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at, report_date,
                     items, is_earnings, title, url, session_date)
SELECT format('0000021344-%s-%s', to_char(d, 'YY'), lpad((2 * n)::text, 6, '0')), 21344, '8-K',
       false, d + time '10:58', d, '{2.02,9.01}', true, '8-K — Earnings release (Item 2.02)',
       format('https://www.sec.gov/Archives/edgar/data/21344/example-%s-8k.htm', d), d
FROM (SELECT n, r::date + CASE extract(isodow FROM r) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END AS d
      FROM generate_series('2017-01-27'::date, '2026-10-27'::date, interval '3 months')
           WITH ORDINALITY AS g(r, n)) q;

INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at, report_date,
                     items, is_earnings, title, url, session_date)
SELECT format('0000021344-%s-%s', to_char(d, 'YY'), lpad((2 * n + 1)::text, 6, '0')), 21344,
       CASE WHEN extract(month FROM d) <= 2 THEN '10-K' ELSE '10-Q' END, false,
       (d + 1) + time '21:30', d - 30, NULL, false,
       CASE WHEN extract(month FROM d) <= 2 THEN '10-K — Annual report' ELSE '10-Q — Quarterly report' END,
       format('https://www.sec.gov/Archives/edgar/data/21344/example-%s-10q.htm', d),
       (d + CASE extract(isodow FROM d) WHEN 4 THEN 4 WHEN 5 THEN 3 ELSE 2 END)::date
FROM (SELECT n, r::date + CASE extract(isodow FROM r) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END AS d
      FROM generate_series('2017-01-27'::date, '2026-10-27'::date, interval '3 months')
           WITH ORDINALITY AS g(r, n)) q;

INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at, report_date,
                     items, is_earnings, title, url, session_date) VALUES
  -- A second filing on the 27 Oct 2026 earnings day: one dot with a count of 2.
  ('0000021344-26-900001', 21344, '8-K', false, '2026-10-27 14:00+00', '2026-10-27',
   '{7.01,9.01}', false, '8-K — Regulation FD disclosure (Item 7.01)',
   'https://www.sec.gov/Archives/edgar/data/21344/example-fd.htm', '2026-10-27'),
  ('0000021344-26-900002', 21344, '8-K', false, '2026-11-23 21:35+00', '2026-11-17',
   '{5.02,9.01}', false, '8-K — Directors or officers change (Item 5.02)',
   'https://www.sec.gov/Archives/edgar/data/21344/example-502.htm', '2026-11-24'),
  -- Amendments are stored but never shown.
  ('0000021344-26-900003', 21344, '10-Q/A', true, '2026-11-02 15:00+00', '2026-09-30',
   NULL, false, '10-Q/A — Amended quarterly report',
   'https://www.sec.gov/Archives/edgar/data/21344/example-10qa.htm', '2026-11-02');

-- XBRL facts for KO: 4.3B shares; four quarters of diluted EPS summing to 3.40.
INSERT INTO fundamental_facts (cik, concept, period_start, period_end, value, unit, form,
                               fiscal_period, filed, accession_no, tag) VALUES
  (21344, 'shares_outstanding', NULL, '2026-10-26', 4300000000, 'shares', '10-Q', 'Q3', '2026-10-28', 'f-q3', 'dei:EntityCommonStockSharesOutstanding'),
  (21344, 'eps_diluted', '2025-01-01', '2025-03-31', 0.75, 'USD/shares', '10-Q', 'Q1', '2025-04-29', 'f-q1-25', 'us-gaap:EarningsPerShareDiluted'),
  (21344, 'eps_diluted', '2025-04-01', '2025-06-30', 0.85, 'USD/shares', '10-Q', 'Q2', '2025-07-29', 'f-q2-25', 'us-gaap:EarningsPerShareDiluted'),
  (21344, 'eps_diluted', '2025-07-01', '2025-09-30', 0.85, 'USD/shares', '10-Q', 'Q3', '2025-10-28', 'f-q3-25', 'us-gaap:EarningsPerShareDiluted'),
  (21344, 'eps_diluted', '2025-01-01', '2025-12-31', 3.00, 'USD/shares', '10-K', 'FY', '2026-01-28', 'f-fy-25', 'us-gaap:EarningsPerShareDiluted'),
  (21344, 'eps_diluted', '2026-01-01', '2026-03-31', 0.90, 'USD/shares', '10-Q', 'Q1', '2026-04-28', 'f-q1-26', 'us-gaap:EarningsPerShareDiluted'),
  (21344, 'eps_diluted', '2026-04-01', '2026-06-30', 1.00, 'USD/shares', '10-Q', 'Q2', '2026-07-28', 'f-q2-26', 'us-gaap:EarningsPerShareDiluted'),
  (21344, 'eps_diluted', '2026-07-01', '2026-09-30', 0.95, 'USD/shares', '10-Q', 'Q3', '2026-10-28', 'f-q3-26', 'us-gaap:EarningsPerShareDiluted');

-- M9: fake statement items (financial_statements, normally built by jobs.financials from the
-- XBRL facts). KO: four fiscal years from its seeded 10-Ks and the latest twelve months from
-- its latest 10-Q; figures grow 4% a year. BRK (one CIK for BRK.A and BRK.B): one year, an
-- insurer's balance sheet without current/long-term split, several share classes.
WITH tags(item, tag) AS (VALUES
  ('revenue', 'Revenues'), ('cost_of_revenue', 'CostOfGoodsAndServicesSold'),
  ('operating_income', 'OperatingIncomeLoss'), ('d_and_a', 'DepreciationDepletionAndAmortization'),
  ('interest_expense', 'InterestExpenseNonoperating'),
  ('pretax_income', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest'),
  ('income_tax', 'IncomeTaxExpenseBenefit'), ('net_income', 'NetIncomeLoss'),
  ('cfo', 'NetCashProvidedByUsedInOperatingActivities'), ('total_assets', 'Assets'),
  ('current_assets', 'AssetsCurrent'), ('cash', 'CashAndCashEquivalentsAtCarryingValue'),
  ('short_term_investments', 'ShortTermInvestments'), ('receivables', 'AccountsReceivableNetCurrent'),
  ('inventory', 'InventoryNet'), ('inventory_start', 'InventoryNet'), ('total_liabilities', 'Liabilities'),
  ('current_liabilities', 'LiabilitiesCurrent'), ('long_term_liabilities', 'LiabilitiesNoncurrent'),
  ('accounts_payable', 'AccountsPayableCurrent'), ('short_term_debt', 'DebtCurrent'),
  ('long_term_debt', 'LongTermDebtNoncurrent'), ('equity', 'StockholdersEquity')),
periods AS (
  SELECT 'FY' AS kind, report_date AS e, accession_no AS acc,
         (accepted_at AT TIME ZONE 'UTC')::date AS filed,
         (row_number() OVER (ORDER BY report_date DESC) - 1)::int AS i
  FROM filings WHERE cik = 21344 AND form_type = '10-K' AND report_date >= '2022-06-01'
  UNION ALL
  (SELECT 'TTM', report_date, accession_no, (accepted_at AT TIME ZONE 'UTC')::date, -1
   FROM filings WHERE cik = 21344 AND form_type = '10-Q' AND NOT is_amendment
   ORDER BY report_date DESC LIMIT 1))
INSERT INTO financial_statements (cik, period_kind, period_start, period_end, fiscal_year, filed,
                                  accession_no, items, sources)
SELECT 21344, kind, e - 364, e, extract(year FROM e)::int, filed, acc,
       jsonb_build_object(
         'revenue', 46e9 * f, 'cost_of_revenue', 18e9 * f, 'gross_profit', 28e9 * f,
         'operating_income', 13e9 * f, 'd_and_a', 1.1e9, 'interest_expense', 1.6e9,
         'pretax_income', 15e9 * f, 'income_tax', 3e9 * f, 'net_income', 12e9 * f, 'cfo', 11e9 * f,
         'total_assets', 100e9 - 2e9 * i, 'current_assets', 30e9, 'cash', 10e9,
         'short_term_investments', 2e9, 'receivables', 3.5e9, 'inventory', 4.5e9,
         'inventory_start', 4.3e9, 'total_liabilities', 72e9 - 1e9 * i, 'current_liabilities', 24e9,
         'long_term_liabilities', 48e9 - 1e9 * i, 'accounts_payable', 5.5e9, 'short_term_debt', 4e9,
         'long_term_debt', 40e9, 'debt', 44e9, 'equity', 28e9 - 1e9 * i, 'shares', 4.3e9),
       (SELECT jsonb_object_agg(item, jsonb_build_object('tag', 'us-gaap:' || tag,
                                                         'accession_no', acc, 'filed', filed))
        FROM tags)
       || jsonb_build_object(
         'gross_profit', jsonb_build_object('derived', 'revenue − cost_of_revenue', 'parts',
           jsonb_build_array(jsonb_build_object('tag', 'us-gaap:Revenues'),
                             jsonb_build_object('tag', 'us-gaap:CostOfGoodsAndServicesSold'))),
         'debt', jsonb_build_object('derived', 'short_term_debt + long_term_debt', 'parts', '[]'::jsonb),
         'shares', jsonb_build_object('tag', 'dei:EntityCommonStockSharesOutstanding',
                                      'accession_no', acc, 'as_of', filed - 2))
       || CASE WHEN i = 3 THEN jsonb_build_object('net_income', jsonb_build_object(
            'tag', 'us-gaap:ProfitLoss', 'accession_no', acc, 'filed', filed,
            'note', 'includes minority interests')) ELSE '{}'::jsonb END
FROM periods CROSS JOIN LATERAL (SELECT 1.0 - 0.04 * i AS f) AS g;

INSERT INTO financial_statements (cik, period_kind, period_start, period_end, fiscal_year, filed,
                                  accession_no, items, sources) VALUES
  (1067983, 'FY', '2025-01-01', '2025-12-31', 2025, '2026-02-24', '0001067983-26-000001',
   '{"revenue": 370e9, "pretax_income": 110e9, "income_tax": 21e9, "net_income": 89e9,
     "d_and_a": 13e9, "interest_expense": 5e9, "cfo": 49e9, "total_assets": 1150e9,
     "cash": 160e9, "total_liabilities": 500e9, "long_term_debt": 125e9, "debt": 125e9,
     "equity": 650e9}',
   '{"revenue": {"tag": "us-gaap:Revenues", "accession_no": "0001067983-26-000001"},
     "shares": {"multi_class": true}}');

-- Past picks (SPEC §4.2). No row for today: the homepage shows the fallback-hash pick until
-- the e2e test runs jobs.pick. OLDCO was featured before it was delisted.
-- M7: fake KO headlines (red dots), one a month over the last year, published 14:00 UTC
-- (before the close: plotted that day). 16 Sep 2026 has 5 (the daily cap). The 24 Nov one was
-- published at 4:00 PM ET on 23 Nov (at the close: plotted the next session), just before the
-- 8-K 5.02 filed at 4:35 PM: red and yellow on one day. None on 27/29 Oct (the M4 popover tests) or
-- around 15 Jun (the volume spike without news). The 4 more on 16 Sep don't name the company: they
-- are "Related coverage" in the list.
INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,
                           headline_key, source, url, session_date)
SELECT 1, 'finnhub', 'e2e-' || n,
       CASE WHEN n = 11 THEN timestamptz '2026-11-23 21:00+00' ELSE d + time '14:00' AT TIME ZONE 'UTC' END,
       format('Example headline %s about the beverage maker Coca-Cola', n),
       format('example headline %s about the beverage maker coca cola', n),
       (ARRAY['Example Wire', 'Daily Ledger', 'Market Notes'])[1 + n % 3],
       format('https://news.example.com/ko/%s', n), d
FROM unnest(ARRAY['2025-12-15', '2026-01-20', '2026-02-18', '2026-03-18', '2026-04-20',
                  '2026-05-19', '2026-07-15', '2026-08-18', '2026-09-16', '2026-10-20',
                  '2026-11-24']::date[]) WITH ORDINALITY AS t(d, n);
INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,
                           headline_key, source, url, session_date)
SELECT 1, 'finnhub', 'e2e-sep-' || k, timestamptz '2026-09-16 14:00+00' + k * interval '10 minutes',
       format('Analysts weigh in on the bottler, part %s', k),
       format('analysts weigh in on the bottler part %s', k), 'Daily Ledger',
       format('https://news.example.com/ko/sep-%s', k), '2026-09-16'
FROM generate_series(1, 4) AS k;
INSERT INTO news_fetch_status (security_id, backfilled_from, fetched_through) VALUES
  (1, '2025-12-12', '2026-12-11');

INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES
  ('2026-12-10', 1, 'random'),
  ('2026-12-09', 5, 'random'),
  ('2026-12-08', 2, 'manual'),
  ('2025-06-02', 3, 'random');

-- A fake AI summary for KO (SPEC §6.5): made-up text, like the prices.
INSERT INTO stock_summaries (security_id, written_on, as_of_session, business, recent, model,
                             inputs, input_tokens, output_tokens) VALUES
  (1, '2026-12-11', '2026-12-10',
   'Example text for the test site. The company sells drinks concentrates to bottlers around'
   || ' the world, who sell the finished drinks to shops and restaurants.',
   'Example text for the test site. The stock rose 8% over the past month, more than its sector.'
   || E'\nAn earnings release in late October beat expectations, headlines say.'
   || E'\nA management change followed in November.',
   'claude-opus-5-5', '{}', 3000, 300);


-- Yahoo fallback (SPEC §6.2): fake provider figures for BRK.B, fetched the day before the last
-- session at that day's close: 2.00B B-share equivalents and a P/E of 15. BRK.A and FRGN have
-- none, so they stay n/a.
INSERT INTO provider_fundamentals (security_id, provider, fetched_at, price, market_cap, eps_ttm)
SELECT 5, 'yahoo', '2026-12-10 22:00+00', close, close * 2e9, close / 15
FROM daily_prices WHERE security_id = 5 AND session_date = '2026-12-11';

-- Classification shown in Key stats: the SEC industry code behind our sector, and Yahoo's
-- sector and industry (fake provider rows; KO and BRK.A have no market-cap figures from it).
INSERT INTO sec_companies (cik, name, sic_code, sic_description) VALUES
  (21344, 'COCA COLA CO', 2080, 'Beverages'),
  (1067983, 'BERKSHIRE HATHAWAY INC', 6331, 'Fire, Marine & Casualty Insurance'),
  (9000003, 'FOREIGN EXAMPLE LTD', 3674, 'Semiconductors & Related Devices');
UPDATE provider_fundamentals SET sector = 'Financial Services', industry = 'Insurance - Diversified'
WHERE security_id = 5;
INSERT INTO provider_fundamentals (security_id, provider, fetched_at, sector, industry, error) VALUES
  (1, 'yahoo', '2026-12-10 22:00+00', 'Consumer Defensive', 'Beverages - Non-Alcoholic', NULL),
  (4, 'yahoo', '2026-12-10 22:00+00', 'Financial Services', 'Insurance - Diversified', 'no USD market cap');

-- Accounts (SPEC §5.6): a member with free access, so the older tests see every stock, and a
-- paying member. Fake sign-in user ids are "fake:<email>".
INSERT INTO app_users (user_id, email, name, approved, premium_override, created_at, last_seen_at) VALUES
  ('fake:member@example.com', 'member@example.com', 'Member', true, true, '2026-11-01 12:00+00', '2026-12-12 09:00+00');
INSERT INTO app_users (user_id, email, name, approved, stripe_customer_id, subscription_id,
  subscription_status, current_period_end, created_at, last_seen_at) VALUES
  ('fake:payer@example.com', 'payer@example.com', 'Payer', true, 'cus_seed_payer', 'sub_seed_payer',
   'active', '2027-01-05 00:00+00', '2026-12-05 12:00+00', '2026-12-11 18:00+00');

-- Votes and the leaderboard (SPEC §5.11): made-up players and scores on the seeded picks.
-- Dec 10's week is not scored yet. Player numbers follow the insert order (member is 1).
INSERT INTO app_users (user_id, email, name, approved, nickname, created_at, last_seen_at) VALUES
  ('fake:bull@example.com', 'bull@example.com', 'Bull', false, 'Bull Run', '2026-11-02 12:00+00', '2026-12-11 12:00+00'),
  ('fake:bear@example.com', 'bear@example.com', 'Bear', false, 'BearHug', '2026-11-03 12:00+00', '2026-12-11 12:00+00'),
  ('fake:quiet@example.com', 'quiet@example.com', 'Quiet', false, NULL, '2026-11-04 12:00+00', '2026-12-11 12:00+00'),
  ('fake:lucky@example.com', 'lucky@example.com', 'Lucky', false, 'Lucky_7', '2026-11-05 12:00+00', '2026-12-11 12:00+00');
INSERT INTO pick_results (pick_date, security_id, start_session, end_session, outcome) VALUES
  ('2025-06-02', 3, '2025-05-30', '2025-06-06', 'up'),
  ('2026-12-08', 2, '2026-12-07', '2026-12-14', 'down'),
  ('2026-12-09', 5, '2026-12-08', '2026-12-15', 'up');
INSERT INTO pick_votes (user_id, pick_date, direction) VALUES
  ('fake:bull@example.com', '2025-06-02', 'up'), ('fake:bull@example.com', '2026-12-08', 'down'),
  ('fake:bull@example.com', '2026-12-09', 'up'),
  ('fake:bear@example.com', '2025-06-02', 'up'), ('fake:bear@example.com', '2026-12-08', 'up'),
  ('fake:bear@example.com', '2026-12-09', 'up'),
  ('fake:quiet@example.com', '2026-12-09', 'up'),
  ('fake:member@example.com', '2025-06-02', 'up'), ('fake:member@example.com', '2026-12-08', 'up'),
  ('fake:member@example.com', '2026-12-10', 'down'),
  ('fake:lucky@example.com', '2025-06-02', 'down'), ('fake:lucky@example.com', '2026-12-08', 'down'),
  ('fake:lucky@example.com', '2026-12-09', 'down');

-- The 90-day votes: only the 2025 pick is old enough to be scored.
INSERT INTO pick_results (pick_date, horizon_days, security_id, start_session, end_session, outcome) VALUES
  ('2025-06-02', 90, 3, '2025-05-30', '2025-08-28', 'down');
INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction) VALUES
  ('fake:bull@example.com', '2025-06-02', 90, 'down'), ('fake:bear@example.com', '2025-06-02', 90, 'up'),
  ('fake:member@example.com', '2025-06-02', 90, 'down'), ('fake:member@example.com', '2026-12-10', 90, 'up');

-- The closes behind each score (made up, in line with its outcome). The players have all seen
-- these results (results_seen_at is the seeding time), so no test meets the results reveal unless
-- it winds that back. The two of this month were scored one and two days ago, whatever today is.
UPDATE pick_results r SET start_close = d.close,
  resolved_at = CASE r.pick_date WHEN '2026-12-09' THEN now() - interval '1 day'
    WHEN '2026-12-08' THEN now() - interval '2 days' ELSE r.end_session + interval '23 hours' END,
  end_close = d.close * CASE r.horizon_days WHEN 90 THEN 0.88 ELSE CASE r.outcome WHEN 'up' THEN 1.0236 ELSE 0.9688 END END
FROM daily_prices d WHERE d.security_id = r.security_id AND d.session_date = r.start_session;

-- XP (SPEC §5.11): the awards the nightly job would have made, and some made-up streaks.
-- Totals with 10 XP a vote: Bull Run 1885 (Equity Analyst II), BearHug 340, member 135,
-- Lucky_7 55, quiet 35.
INSERT INTO xp_events (user_id, kind, pick_date, horizon_days, xp) VALUES
  ('fake:bull@example.com', 'right', '2025-06-02', 7, 25), ('fake:bull@example.com', 'right', '2025-06-02', 90, 60),
  ('fake:bull@example.com', 'right', '2026-12-08', 7, 25), ('fake:bull@example.com', 'right', '2026-12-09', 7, 25),
  ('fake:bull@example.com', 'right_streak', '2026-12-09', 7, 10),
  ('fake:bull@example.com', 'milestone', '2026-10-07', 0, 50), ('fake:bull@example.com', 'milestone', '2026-10-30', 0, 150),
  ('fake:bear@example.com', 'right', '2025-06-02', 7, 25), ('fake:bear@example.com', 'right', '2026-12-09', 7, 25),
  ('fake:member@example.com', 'right', '2025-06-02', 7, 25), ('fake:member@example.com', 'right', '2025-06-02', 90, 60),
  ('fake:lucky@example.com', 'right', '2026-12-08', 7, 25),
  ('fake:quiet@example.com', 'right', '2026-12-09', 7, 25);
INSERT INTO xp_events (user_id, kind, pick_date, horizon_days, xp)
  SELECT 'fake:bull@example.com', 'daily_streak', d, 0, 25 FROM generate_series('2026-10-01'::date, '2026-11-29', '1 day') d;
INSERT INTO xp_events (user_id, kind, pick_date, horizon_days, xp)
  SELECT 'fake:bear@example.com', 'daily_streak', d, 0, 25 FROM generate_series('2026-11-20'::date, '2026-11-29', '1 day') d;
INSERT INTO player_stats (user_id, daily_streak, best_daily_streak, right_streak, best_right_streak, as_of) VALUES
  ('fake:member@example.com', 2, 4, 1, 1, '2026-12-11'),
  ('fake:bull@example.com', 0, 60, 3, 3, '2026-12-11');

-- Streaming channels (SPEC §5.11): made-up channel names.
INSERT INTO stream_links (user_id, platform, channel_id, channel) VALUES
  ('fake:bull@example.com', 'twitch', 'fake-twitch-bullrun_live', 'bullrun_live'),
  ('fake:bear@example.com', 'kick', 'fake-kick-bearhug', 'bearhug');

-- Achievement XP (SPEC §5.11): the awards for what the seeded players have earned, recorded as
-- the backfill (no day: lifetime XP only), so no test changes another's XP by viewing a profile.
-- Totals: Bull Run 750, BearHug 250, member 225, quiet 125, Lucky_7 100.
INSERT INTO achievement_awards (user_id, code, xp) VALUES
  ('fake:bear@example.com', 'both-ways', 25),
  ('fake:bear@example.com', 'first-call', 25),
  ('fake:bear@example.com', 'fortune', 75),
  ('fake:bear@example.com', 'named', 25),
  ('fake:bear@example.com', 'on-the-board', 25),
  ('fake:bear@example.com', 'promoted', 25),
  ('fake:bear@example.com', 'rainy-day', 25),
  ('fake:bear@example.com', 'streamer', 25),
  ('fake:bull@example.com', 'analyst', 75),
  ('fake:bull@example.com', 'both-ways', 25),
  ('fake:bull@example.com', 'first-call', 25),
  ('fake:bull@example.com', 'fortune', 75),
  ('fake:bull@example.com', 'hat-trick', 75),
  ('fake:bull@example.com', 'long-view', 75),
  ('fake:bull@example.com', 'month-strong', 200),
  ('fake:bull@example.com', 'named', 25),
  ('fake:bull@example.com', 'on-the-board', 25),
  ('fake:bull@example.com', 'promoted', 25),
  ('fake:bull@example.com', 'streamer', 25),
  ('fake:bull@example.com', 'warm-up', 25),
  ('fake:bull@example.com', 'week-strong', 75),
  ('fake:lucky@example.com', 'first-call', 25),
  ('fake:lucky@example.com', 'named', 25),
  ('fake:lucky@example.com', 'on-the-board', 25),
  ('fake:lucky@example.com', 'rainy-day', 25),
  ('fake:member@example.com', 'both-ways', 25),
  ('fake:member@example.com', 'first-call', 25),
  ('fake:member@example.com', 'long-view', 75),
  ('fake:member@example.com', 'on-the-board', 25),
  ('fake:member@example.com', 'promoted', 25),
  ('fake:member@example.com', 'rainy-day', 25),
  ('fake:member@example.com', 'warm-up', 25),
  ('fake:quiet@example.com', 'first-call', 25),
  ('fake:quiet@example.com', 'fortune', 75),
  ('fake:quiet@example.com', 'on-the-board', 25);

-- The blog (SPEC §5.7): one published article and this week's generated draft. Fake text.
INSERT INTO blog_posts (slug, title, summary, body, status, week_start, week_end, tickers, model,
  created_at, updated_at, published_at) VALUES
  ('staples-steady-as-banks-wobble-2026-12-04', 'Staples steady as banks wobble',
   'Coca-Cola held its ground in a week when financials slipped and the S&P 500 barely moved.',
   E'A quiet week for the market hid some sharp moves underneath.\n\n'
   '## The stocks of the day\n'
   '[The Coca-Cola Company](/stock/KO) rose **2.1%** after its pick, ahead of its sector and the S&P 500. '
   'Headlines pointed to steady demand.\n\n'
   '## Sectors\n- Consumer staples led\n- Financials lagged\n\n'
   '## What to watch\nAn 8-K filed on Thursday names a shareholder meeting next month.',
   'published', '2026-11-30', '2026-12-04', '{KO}', 'claude-e2e',
   '2026-12-06 03:10+00', '2026-12-06 09:00+00', '2026-12-06 09:00+00'),
  ('miners-slide-as-oil-firms-2026-12-11', 'Miners slide as oil firms',
   'A draft nobody has reviewed yet.',
   E'Draft opening paragraph.\n\n## The stocks of the day\n[Berkshire Hathaway](/stock/BRK.B) was flat.',
   'draft', '2026-12-07', '2026-12-11', '{BRK.B}', 'claude-e2e',
   '2026-12-13 03:10+00', '2026-12-13 03:10+00', NULL);

-- Lifestyle (SPEC §5.10): migration 0014 seeds four vests and hidden destinations; add books, two
-- more vests and show one destination so every category appears.
INSERT INTO lifestyle_items (category, title, subtitle, note, url, position) VALUES
  ('books', 'The Intelligent Investor', 'Benjamin Graham', 'The classic on value investing.',
   'https://www.amazon.com/s?k=the+intelligent+investor', 1),
  -- Fake ASINs: the e2e tests answer Amazon's image server themselves (lifestyle.spec.ts).
  ('books', 'Example Book Two', 'A. Writer', 'A cover from the link.', 'https://www.amazon.com/Example-Two/dp/0000000002/ref=sr_1_1', 2),
  ('books', 'Example Book Three With a Much Longer Title', 'B. Writer', '', 'https://www.amazon.com/dp/B000000003/?k=x', 3),
  ('books', 'Example Book Four', 'C. Writer', 'Amazon has no cover for it.', 'https://www.amazon.com/dp/B000000004', 4),
  ('books', 'Example Book Five', 'D. Writer', 'A cover from the link.', 'https://www.amazon.com/gp/product/0000000005', 5),
  ('books', 'Example Book Six', 'E. Writer', 'A cover from the link.', 'https://www.amazon.com/dp/0000000006', 6);
UPDATE lifestyle_items SET visible = true, url = 'https://flights.booking.com/' WHERE category = 'flights' AND title = 'New York';
-- A vest with a product link (fake ASIN), for its photo; then one Amazon has no photo of and one it has.
UPDATE lifestyle_items SET url = 'https://www.amazon.com/Arcteryx-Vest/dp/B00000000V/ref=sr_1_1' WHERE category = 'clothing' AND title = 'Arc''teryx';
INSERT INTO lifestyle_items (category, title, subtitle, note, url, position) VALUES
  ('clothing', 'Example Vest Five', 'No photo', '', 'https://www.amazon.com/dp/B000000004?psc=1', 5),
  ('clothing', 'Example Vest Six', 'With a photo', '', 'https://www.amazon.com/dp/B00000006V', 6);

-- Robot players (SPEC §5.11): one robot with a vote on the pick whose week is still open, so it
-- shows on the XP board (10 XP) but not on the scored boards. Its player number comes last.
INSERT INTO app_users (user_id, email, name, approved, nickname, is_bot, bot_vote_chance, bot_style,
  created_at) VALUES
  ('bot:001', 'bot-001@bots.invalid', 'Tin Oracle', false, 'Tin Oracle', true, 0.6, 'random',
   '2026-11-06 12:00+00');
INSERT INTO pick_votes (user_id, pick_date, direction) VALUES ('bot:001', '2026-12-10', 'up');

-- Insider trades (SPEC §6.8): fake Form 4 reports for KO, with made-up names, dated relative to
-- today so they stay inside the 12-month window.
INSERT INTO insider_filings (accession_no, cik, accepted_at, document, fetched_at) VALUES
  ('0000021344-26-800001', 21344, now() - interval '20 days', 'form4.xml', now()),
  ('0000021344-26-800002', 21344, now() - interval '45 days', 'form4.xml', now()),
  ('0000021344-26-800003', 21344, now() - interval '90 days', 'form4.xml', now()),
  ('0000021344-26-800004', 21344, now() - interval '150 days', 'form4.xml', now()),
  ('0000021344-26-800005', 21344, now() - interval '200 days', 'form4.xml', now()),
  ('0000021344-26-800006', 21344, now() - interval '260 days', 'form4.xml', now());
INSERT INTO insider_trades (accession_no, seq, cik, owner_name, owner_role, trade_date, code, shares,
                            price, shares_after, planned, after_exercise) VALUES
  ('0000021344-26-800001', 1, 21344, 'EXAMPLE JANE Q', 'Director', current_date - 21, 'P',
   5000, 61.20, 25000, false, false),
  ('0000021344-26-800002', 1, 21344, 'SAMPLE ROBERT T', 'EVP and CFO', current_date - 46, 'S',
   40000, 63.80, 120000, true, false),
  ('0000021344-26-800003', 1, 21344, 'PLACEHOLDER ANA', 'President and COO', current_date - 91,
   'S', 150000, 62.10, 310000, false, true),
  ('0000021344-26-800004', 1, 21344, 'SAMPLE ROBERT T', 'EVP and CFO', current_date - 151, 'S',
   40000, 60.40, 160000, true, false),
  ('0000021344-26-800005', 1, 21344, 'DEMO HOLDINGS LLC', '10% owner', current_date - 201, 'P',
   20000, 58.75, 900000, false, false),
  ('0000021344-26-800006', 1, 21344, 'FICTIVE MARK', 'SVP, General Counsel', current_date - 261,
   'S', 12000, 59.90, 48000, false, false);
