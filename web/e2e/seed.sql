-- Deterministic e2e data (fake prices; never real market data, the repo is public).
-- KO: weekly bars 1962-01-05 .. 2021-11-05, daily bars 2021-11-08 .. 2026-12-11 (weekdays).
-- META: renamed from FB on 2022-06-09. OLDCO: delisted 2025-06-30.
-- M6: a moving S&P 500, KO volume spikes and dividends for the analytics cards.
-- M4: fake SEC filings and XBRL facts for KO; BRK.A/BRK.B (one CIK, multi-class) and FRGN
-- (a 20-F filer) for the "n/a" cases. key_stats is then computed by the real jobs.stats.
INSERT INTO securities (security_id, ticker, name, cik, sector, first_listed_seen) VALUES
  (1, 'KO', 'Coca-Cola Company (The) Common Stock', 21344, 'Consumer Staples', '2026-12-01'),
  (2, 'META', 'Example Platforms Inc. Class A Common Stock', NULL, 'Communication Services', '2026-12-01'),
  (3, 'OLDCO', 'Old Company Inc. Common Stock', NULL, 'Industrials', '2025-01-02'),
  (4, 'BRK.A', 'Berkshire Hathaway Inc. Common Stock', 1067983, 'Financials', '2026-12-01'),
  (5, 'BRK.B', 'Berkshire Hathaway Inc. New Common Stock', 1067983, 'Financials', '2026-12-01'),
  (6, 'FRGN', 'Foreign Example Ltd. American Depositary Shares', 9000003, 'Technology', '2026-12-01'),
  (7, 'KOF', 'Coca-Cola Femsa S.A.B. de C.V. American Depositary Shares', NULL, 'Consumer Staples', '2026-12-01');
UPDATE securities SET is_active = false, delisted_on = '2025-06-30' WHERE security_id = 3;
UPDATE securities SET is_multi_class = true WHERE security_id IN (4, 5);
UPDATE securities SET is_foreign_filer = true WHERE security_id = 6;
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
UPDATE daily_prices SET open = close, high = close + 1, low = close - 1 WHERE security_id IN (1, 7);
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
                               fiscal_period, filed, accession_no) VALUES
  (21344, 'shares_outstanding', NULL, '2026-10-26', 4300000000, 'shares', '10-Q', 'Q3', '2026-10-28', 'f-q3'),
  (21344, 'eps_diluted', '2025-01-01', '2025-03-31', 0.75, 'USD/shares', '10-Q', 'Q1', '2025-04-29', 'f-q1-25'),
  (21344, 'eps_diluted', '2025-04-01', '2025-06-30', 0.85, 'USD/shares', '10-Q', 'Q2', '2025-07-29', 'f-q2-25'),
  (21344, 'eps_diluted', '2025-07-01', '2025-09-30', 0.85, 'USD/shares', '10-Q', 'Q3', '2025-10-28', 'f-q3-25'),
  (21344, 'eps_diluted', '2025-01-01', '2025-12-31', 3.00, 'USD/shares', '10-K', 'FY', '2026-01-28', 'f-fy-25'),
  (21344, 'eps_diluted', '2026-01-01', '2026-03-31', 0.90, 'USD/shares', '10-Q', 'Q1', '2026-04-28', 'f-q1-26'),
  (21344, 'eps_diluted', '2026-04-01', '2026-06-30', 1.00, 'USD/shares', '10-Q', 'Q2', '2026-07-28', 'f-q2-26'),
  (21344, 'eps_diluted', '2026-07-01', '2026-09-30', 0.95, 'USD/shares', '10-Q', 'Q3', '2026-10-28', 'f-q3-26');

-- Past picks (SPEC §4.2). No row for today: the homepage shows the fallback-hash pick until
-- the e2e test runs jobs.pick. OLDCO was featured before it was delisted.
-- M7: fake KO headlines (red dots), one a month over the last year, published 14:00 UTC
-- (before the close: plotted that day). 16 Sep 2026 has 5 (the daily cap). The 24 Nov one was
-- published at 4:00 PM ET on 23 Nov (at the close: plotted the next session), just before the
-- 8-K 5.02 filed at 4:35 PM: red and yellow on one day. None on 27/29 Oct (the M4 popover tests) or
-- around 15 Jun (the unexplained volume spike).
INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,
                           headline_key, source, url, session_date)
SELECT 1, 'finnhub', 'e2e-' || n,
       CASE WHEN n = 11 THEN timestamptz '2026-11-23 21:00+00' ELSE d + time '14:00' AT TIME ZONE 'UTC' END,
       format('Example headline %s about the beverage maker', n),
       format('example headline %s about the beverage maker', n),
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

