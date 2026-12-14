-- Milestone 2: prices, corporate actions, benchmark, fetch status. See SPEC.md §3.2 and §4.1.

-- Daily bars as delivered by the provider: split-adjusted, not dividend-adjusted.
-- Kept for the last 5 years + 30 days; older weeks move to weekly_prices (jobs.compact).
CREATE TABLE daily_prices (
  security_id  integer NOT NULL REFERENCES securities,
  session_date date NOT NULL,
  open   real NOT NULL,
  high   real NOT NULL,
  low    real NOT NULL,
  close  real NOT NULL,
  volume bigint NOT NULL,
  PRIMARY KEY (security_id, session_date)
);

-- Weekly bars for history older than the daily window. week_end = last session of the ISO week.
CREATE TABLE weekly_prices (
  security_id integer NOT NULL REFERENCES securities,
  week_end    date NOT NULL,
  open   real NOT NULL,
  high   real NOT NULL,
  low    real NOT NULL,
  close  real NOT NULL,
  volume bigint NOT NULL,
  PRIMARY KEY (security_id, week_end)
);

CREATE TABLE corporate_actions (
  security_id integer NOT NULL REFERENCES securities,
  ex_date     date NOT NULL,
  action      text NOT NULL CHECK (action IN ('split', 'dividend')),
  value       double precision NOT NULL,  -- split ratio (2.0 = 2-for-1) or cash per share
  PRIMARY KEY (security_id, ex_date, action)
);

-- Index closes. '^GSPC' = S&P 500 price index. Its dates double as the trading calendar.
CREATE TABLE benchmark_prices (
  symbol       text NOT NULL,
  session_date date NOT NULL,
  close        double precision NOT NULL,
  PRIMARY KEY (symbol, session_date)
);

CREATE TABLE price_fetch_status (
  security_id          integer PRIMARY KEY REFERENCES securities,
  last_success_session date,
  last_attempt_at      timestamptz,
  last_full_fetch_at   timestamptz,
  consecutive_failures smallint NOT NULL DEFAULT 0,
  last_error           text,
  needs_full_refetch   boolean NOT NULL DEFAULT true
);
