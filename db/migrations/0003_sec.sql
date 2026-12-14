-- Milestone 4: SEC filings, fundamentals, sectors and key stats. See SPEC.md §2.2, §3.3, §3.5.

-- One row per SEC registrant we track (a CIK can back several of our tickers: BRK.A, BRK.B).
-- Also the sec job's bookkeeping: what was fetched when, and failures to retry.
CREATE TABLE sec_companies (
  cik                  integer PRIMARY KEY,
  name                 text,
  entity_type          text,
  sic_code             smallint,
  sic_description      text,
  latest_annual_form   text,                 -- '10-K' | '20-F' | '40-F' | NULL (none filed)
  is_foreign_filer     boolean NOT NULL DEFAULT false,
  files_ncsr           boolean NOT NULL DEFAULT false,  -- registered fund (N-CSR filer)
  sec_tickers          text[],
  filings_loaded_from  date,                 -- older history pages fetched back to here
  last_accepted_at     timestamptz,          -- newest stored filing
  submissions_at       timestamptz,          -- last successful submissions fetch
  facts_at             timestamptz,          -- last successful companyfacts fetch
  needs_facts          boolean NOT NULL DEFAULT true,
  last_attempt_at      timestamptz,
  consecutive_failures smallint NOT NULL DEFAULT 0,
  last_error           text
);

CREATE TABLE filings (
  accession_no text PRIMARY KEY,             -- '0000021344-26-000012'
  cik          integer NOT NULL,             -- joins to securities.cik (all share classes)
  form_type    text NOT NULL,
  is_amendment boolean NOT NULL,
  accepted_at  timestamptz NOT NULL,         -- acceptanceDateTime (UTC)
  report_date  date,
  items        text[],                       -- 8-K item numbers
  is_earnings  boolean NOT NULL DEFAULT false,
  title        text NOT NULL,                -- generated, e.g. '8-K — Earnings release (Item 2.02)'
  url          text NOT NULL,                -- primary document on sec.gov
  session_date date NOT NULL                 -- trading session it is plotted on (§6.1)
);  -- retained: last 10 years
CREATE INDEX filings_cik_session ON filings (cik, session_date);
CREATE INDEX filings_cik_accepted ON filings (cik, accepted_at DESC);

-- Raw XBRL facts we use. Instant facts (shares) have no period_start, so uniqueness treats
-- NULLs as equal; a primary key cannot contain NULLs.
CREATE TABLE fundamental_facts (
  cik           integer NOT NULL,
  concept       text NOT NULL CHECK (concept IN ('shares_outstanding','eps_diluted','eps_basic')),
  period_start  date,
  period_end    date NOT NULL,
  value         double precision NOT NULL,
  unit          text NOT NULL,
  form          text NOT NULL,
  fiscal_period text,
  filed         date NOT NULL,
  accession_no  text NOT NULL,
  UNIQUE NULLS NOT DISTINCT (cik, concept, period_start, period_end, accession_no)
);

-- SIC -> our sector names (Appendix A). Codes in no range are 'Unclassified'.
CREATE TABLE sic_sectors (
  sic_from smallint NOT NULL,
  sic_to   smallint NOT NULL,
  sector   text NOT NULL,
  PRIMARY KEY (sic_from, sic_to),
  CHECK (sic_from <= sic_to)
);
INSERT INTO sic_sectors (sic_from, sic_to, sector) VALUES
  (100, 999, 'Consumer Staples'),
  (1000, 1299, 'Materials'),
  (1300, 1399, 'Energy'),
  (1400, 1499, 'Materials'),
  (1500, 1799, 'Industrials'),
  (2000, 2199, 'Consumer Staples'),
  (2200, 2399, 'Consumer Discretionary'),
  (2400, 2699, 'Materials'),
  (2700, 2799, 'Communication Services'),
  (2800, 2829, 'Materials'),
  (2830, 2836, 'Health Care'),
  (2840, 2844, 'Consumer Staples'),
  (2850, 2899, 'Materials'),
  (2900, 2999, 'Energy'),
  (3000, 3399, 'Materials'),
  (3400, 3569, 'Industrials'),
  (3570, 3579, 'Technology'),
  (3580, 3599, 'Industrials'),
  (3600, 3629, 'Technology'),
  (3630, 3639, 'Consumer Discretionary'),
  (3640, 3699, 'Technology'),
  (3710, 3716, 'Consumer Discretionary'),
  (3717, 3799, 'Industrials'),
  (3800, 3840, 'Technology'),
  (3841, 3851, 'Health Care'),
  (3852, 3899, 'Technology'),
  (3900, 3999, 'Consumer Discretionary'),
  (4000, 4799, 'Industrials'),
  (4800, 4899, 'Communication Services'),
  (4900, 4999, 'Utilities'),
  (5000, 5199, 'Industrials'),
  (5200, 5399, 'Consumer Discretionary'),
  (5400, 5499, 'Consumer Staples'),
  (5500, 5911, 'Consumer Discretionary'),
  (5912, 5912, 'Consumer Staples'),
  (5913, 5999, 'Consumer Discretionary'),
  (6000, 6499, 'Financials'),
  (6500, 6553, 'Real Estate'),
  (6700, 6797, 'Financials'),
  (6798, 6798, 'Real Estate'),
  (6799, 6799, 'Financials'),
  (7000, 7099, 'Consumer Discretionary'),
  (7100, 7369, 'Industrials'),
  (7370, 7379, 'Technology'),
  (7380, 7799, 'Industrials'),
  (7800, 7999, 'Communication Services'),
  (8000, 8099, 'Health Care'),
  (8100, 8999, 'Industrials');

-- No two ranges may overlap.
ALTER TABLE sic_sectors ADD CONSTRAINT sic_sectors_no_overlap
  EXCLUDE USING gist (int4range(sic_from, sic_to, '[]') WITH &&);

CREATE FUNCTION sic_sector(code integer) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT sector FROM sic_sectors WHERE code BETWEEN sic_from AND sic_to),
                  'Unclassified')
$$;

-- Recomputed nightly by jobs.stats (SPEC §6.2).
CREATE TABLE key_stats (
  security_id         integer PRIMARY KEY REFERENCES securities,
  as_of_session       date,
  last_close          real,
  change_1d           real,
  market_cap          double precision,
  pe_ttm              real,
  eps_ttm             real,
  eps_basis           text CHECK (eps_basis IN ('diluted','basic')),
  shares_outstanding  bigint,                -- split-adjusted to as_of_session
  shares_as_of        date,
  latest_report_form  text,                  -- latest 10-K/10-Q (or 20-F/40-F)
  latest_report_filed date,
  latest_volume       bigint,
  avg_volume_3m       bigint,
  high_52w            real,
  low_52w             real,
  fundamentals_status text NOT NULL CHECK (fundamentals_status IN
                      ('ok','foreign_filer','multi_class','missing','stale','negative_eps')),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO web_ro;
    GRANT EXECUTE ON FUNCTION sic_sector(integer) TO web_ro;
  END IF;
END $$;
