-- Milestone 9: financial ratios. See SPEC.md §3.3 and §6.4.

-- Every XBRL tag of the statement items is stored under our concept name, with the tag itself.
-- Existing rows get the tag they were read from.
ALTER TABLE fundamental_facts ADD COLUMN tag text;
UPDATE fundamental_facts SET tag = CASE concept
  WHEN 'shares_outstanding' THEN 'dei:EntityCommonStockSharesOutstanding'
  WHEN 'eps_diluted' THEN 'us-gaap:EarningsPerShareDiluted'
  WHEN 'eps_basic' THEN 'us-gaap:EarningsPerShareBasic'
END;
ALTER TABLE fundamental_facts ALTER COLUMN tag SET NOT NULL;
ALTER TABLE fundamental_facts DROP CONSTRAINT fundamental_facts_concept_check;
DO $$
DECLARE c text;
BEGIN  -- the old unique key; its generated name is truncated, so look it up
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'fundamental_facts'::regclass AND contype = 'u' LOOP
    EXECUTE format('ALTER TABLE fundamental_facts DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE fundamental_facts ADD CONSTRAINT fundamental_facts_key
  UNIQUE NULLS NOT DISTINCT (cik, concept, tag, period_start, period_end, accession_no);
-- The concepts are listed in jobs/financials/concepts.py; jobs.sec writes only those.
ALTER TABLE fundamental_facts ADD CONSTRAINT fundamental_facts_concept_check
  CHECK (concept ~ '^[a-z_]+$');

-- The stored companyfacts hold only the old three concepts: the next jobs.sec run downloads
-- every company's facts again (as `python -m jobs.sec --refetch-facts` would).
UPDATE sec_companies SET needs_facts = true;

-- Statement items per fiscal year and for the trailing twelve months, rebuilt nightly by
-- jobs.financials. items: concept -> value (USD; shares as a count). sources: concept ->
-- {tag | derived, accession_no, filed, note}.
CREATE TABLE financial_statements (
  cik          integer NOT NULL,
  period_kind  text NOT NULL CHECK (period_kind IN ('FY', 'TTM')),
  period_start date,
  period_end   date NOT NULL,
  fiscal_year  smallint NOT NULL,
  filed        date,                         -- the 10-K (FY) or 10-Q (TTM) it comes from
  accession_no text,
  items        jsonb NOT NULL,
  sources      jsonb NOT NULL,
  built_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cik, period_kind, period_end)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON financial_statements TO web_ro;
  END IF;
END $$;
