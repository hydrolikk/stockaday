-- Milestone 6: the analytics section. See SPEC.md §3.5 and §6.3.

-- Latest analytics per stock, rewritten nightly by jobs.analytics for active stocks (delisted
-- stocks keep their last row). metrics: the numbers of each card; series: their charts.
CREATE TABLE analytics_latest (
  security_id   integer PRIMARY KEY REFERENCES securities,
  as_of_session date NOT NULL,
  metrics       jsonb NOT NULL,
  series        jsonb NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Equal-weighted, daily-rebalanced total-return index per sector (SPEC §6.3, metric 3).
CREATE TABLE sector_index (
  sector         text NOT NULL,
  session_date   date NOT NULL,
  level          double precision NOT NULL,
  n_constituents smallint NOT NULL,
  PRIMARY KEY (sector, session_date)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON analytics_latest, sector_index TO web_ro;
  END IF;
END $$;
