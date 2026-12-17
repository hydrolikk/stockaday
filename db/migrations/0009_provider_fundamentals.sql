-- Market cap and P/E from a price provider when SEC data can't give them (SPEC §6.2):
-- foreign issuers, several share classes, or no usable share count or 12-month EPS.
-- One row per stock, refreshed about weekly by jobs.stats; values as of fetched_at.
CREATE TABLE provider_fundamentals (
  security_id integer PRIMARY KEY REFERENCES securities,
  provider    text NOT NULL,             -- 'yahoo'
  fetched_at  timestamptz NOT NULL,
  price       real,                      -- the provider's price when it reported these
  market_cap  double precision,          -- all share classes, as the provider counts them
  eps_ttm     real,                      -- per share of this ticker, same currency as price
  error       text                       -- why the last fetch gave nothing
);

-- Where key_stats got its market cap and P/E.
ALTER TABLE key_stats ADD COLUMN fundamentals_source text NOT NULL DEFAULT 'sec'
  CHECK (fundamentals_source IN ('sec', 'yahoo'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON provider_fundamentals TO web_ro;
  END IF;
END $$;
