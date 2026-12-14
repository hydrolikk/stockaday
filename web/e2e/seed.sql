-- Deterministic e2e data (fake prices; never real market data, the repo is public).
-- KO: weekly bars 1962-01-05 .. 2021-11-05, daily bars 2021-11-08 .. 2026-12-11 (weekdays).
-- META: renamed from FB on 2022-06-09. OLDCO: delisted 2025-06-30.
INSERT INTO securities (security_id, ticker, name, cik, sector, first_listed_seen) VALUES
  (1, 'KO', 'Coca-Cola Company (The) Common Stock', 21344, 'Consumer Staples', '2026-12-01'),
  (2, 'META', 'Example Platforms Inc. Class A Common Stock', NULL, 'Communication Services', '2026-12-01'),
  (3, 'OLDCO', 'Old Company Inc. Common Stock', NULL, 'Industrials', '2025-01-02');
UPDATE securities SET is_active = false, delisted_on = '2025-06-30' WHERE security_id = 3;
SELECT setval('securities_security_id_seq', 3);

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
             (3, '2024-01-02'::date, '2025-06-27'::date)) AS s(id, first, last)
CROSS JOIN LATERAL generate_series(s.first, s.last, interval '1 day') AS d
CROSS JOIN LATERAL (SELECT round((60 + 10 * sin((d::date - '2021-11-08')::float / 40)
                                 + (d::date - '2021-11-08')::float / 100)::numeric, 2)::real AS c) AS p
WHERE extract(isodow FROM d) < 6;

-- Fixed points the tests assert on: the last two sessions and the 52-week extremes.
UPDATE daily_prices SET close = 94.18, open = 94.93, high = 95.65, low = 94.13, volume = 15074500
  WHERE security_id = 1 AND session_date = '2026-12-11';
UPDATE daily_prices SET close = 95.18 WHERE security_id = 1 AND session_date = '2026-12-10';
UPDATE daily_prices SET high = 120.50 WHERE security_id = 1 AND session_date = '2026-03-02';
UPDATE daily_prices SET low = 40.25 WHERE security_id = 1 AND session_date = '2026-07-15';
-- Outside the 52-week window: must not count.
UPDATE daily_prices SET high = 999, low = 1 WHERE security_id = 1 AND session_date = '2025-12-10';

INSERT INTO weekly_prices (security_id, week_end, open, high, low, close, volume)
SELECT 1, w::date, c, c + 1, c - 1, c, 50000000
FROM generate_series('1962-01-05'::date, '2021-11-05'::date, interval '7 days') AS w
CROSS JOIN LATERAL (SELECT (1 + (w::date - '1962-01-05')::float / 365)::real AS c) AS p;
