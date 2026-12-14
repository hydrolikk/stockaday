-- Milestone 1: ticker universe, change log, job runs. See SPEC.md §3.1 and §3.5.

CREATE TABLE securities (
  security_id       serial PRIMARY KEY,
  ticker            text NOT NULL,             -- current ticker, our format: 'BRK.B'
  name              text NOT NULL,
  cik               integer,                   -- NULL if unmapped
  sic_code          smallint,
  sector            text,
  is_foreign_filer  boolean NOT NULL DEFAULT false,
  is_multi_class    boolean NOT NULL DEFAULT false,
  is_active         boolean NOT NULL DEFAULT true,
  first_listed_seen date NOT NULL,             -- first day we saw it in the directory
  delisted_on       date,                      -- rows are never deleted
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (is_active = (delisted_on IS NULL))
);
-- A delisted ticker can be reused by a new company, so uniqueness applies to active rows only.
CREATE UNIQUE INDEX securities_active_ticker ON securities (ticker) WHERE is_active;
CREATE INDEX securities_ticker ON securities (ticker);
CREATE INDEX securities_cik ON securities (cik);

CREATE TABLE ticker_history (
  security_id integer NOT NULL REFERENCES securities,
  ticker      text NOT NULL,
  valid_from  date NOT NULL,
  valid_to    date,
  PRIMARY KEY (security_id, valid_from)
);
CREATE INDEX ticker_history_ticker ON ticker_history (ticker);

-- Latest NYSE rows of otherlisted.txt, with our classification.
CREATE TABLE directory_current (
  act_symbol       text PRIMARY KEY,
  security_name    text NOT NULL,
  cqs_symbol       text,
  etf              boolean NOT NULL,
  test_issue       boolean NOT NULL,
  classification   text NOT NULL,              -- 'common' or the exclusion kind
  exclusion_reason text,
  seen_on          date NOT NULL
);

CREATE TABLE directory_changes (
  change_id   bigserial PRIMARY KEY,
  change_date date NOT NULL,
  act_symbol  text NOT NULL,
  change_type text NOT NULL CHECK (change_type IN
              ('added','removed','renamed','name_changed','reclassified')),
  detail      jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX directory_changes_date ON directory_changes (change_date);

CREATE TABLE universe_overrides (
  act_symbol text PRIMARY KEY,
  action     text NOT NULL CHECK (action IN ('include','exclude')),
  reason     text NOT NULL
);

CREATE TABLE job_runs (
  run_id      bigserial PRIMARY KEY,
  job         text NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL CHECK (status IN ('running','success','partial','failed')),
  stats       jsonb NOT NULL DEFAULT '{}',
  error       text
);

-- The website's role may read everything we create, and write nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT USAGE ON SCHEMA public TO web_ro;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO web_ro;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO web_ro;
  END IF;
END $$;
