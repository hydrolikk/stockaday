-- The screener (SPEC §5.15) filters and sorts every stock by its scores. They live in one JSON
-- document per stock, which takes about 0.6 s to open for 5,000 stocks; these columns copy the
-- few values the screener reads, so its queries take milliseconds. Postgres fills them from
-- `scores` at each write: the weekly job doesn't know them, and they can't disagree with it.
-- NULL when a stock doesn't have the score.
--
-- A table already readable by web_ro stays readable, new columns included.

ALTER TABLE stock_scores
  -- Yearly volatility over the last 252 sessions (0.25 = 25%).
  ADD COLUMN swings double precision
    GENERATED ALWAYS AS ((scores #>> '{risk,sigma_1y}')::double precision) STORED,
  -- Piotroski's band (strong, middle, weak) and its score out of 9.
  ADD COLUMN strength text GENERATED ALWAYS AS (scores #>> '{piotroski,band}') STORED,
  ADD COLUMN strength_score double precision
    GENERATED ALWAYS AS ((scores #>> '{piotroski,score}')::double precision) STORED,
  -- Altman's zone: safe, grey, distress.
  ADD COLUMN bankruptcy_zone text GENERATED ALWAYS AS (scores #>> '{altman,zone}') STORED,
  -- Where the P/E stands among its own last 5 years of month ends (0 = lowest).
  ADD COLUMN pe_percentile double precision
    GENERATED ALWAYS AS ((scores #>> '{pe_history,percentile}')::double precision) STORED,
  -- The 12-month price trend (last month left out), ranked among all stocks (100 = strongest).
  ADD COLUMN momentum double precision
    GENERATED ALWAYS AS ((scores #>> '{factors,momentum,pct}')::double precision) STORED;
