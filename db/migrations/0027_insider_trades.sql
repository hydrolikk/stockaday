-- Insider trades (SPEC §6.8): the Form 4 reports that officers, directors and 10% owners file
-- with the SEC. jobs.sec lists each company's Form 4s of the last year in insider_filings;
-- jobs.insiders downloads each one once and keeps its open-market purchases (P) and sales (S)
-- in insider_trades. Only filings where the company is the issuer are kept.
CREATE TABLE insider_filings (
  accession_no text PRIMARY KEY,
  cik          integer NOT NULL,
  accepted_at  timestamptz NOT NULL,
  document     text NOT NULL,          -- the raw XML file's name in the filing folder
  fetched_at   timestamptz,            -- null until jobs.insiders has read it
  error        text
);
CREATE INDEX insider_filings_pending ON insider_filings (accepted_at DESC) WHERE fetched_at IS NULL;

CREATE TABLE insider_trades (
  accession_no   text NOT NULL REFERENCES insider_filings ON DELETE CASCADE,
  seq            smallint NOT NULL,     -- the transaction's order in the filing
  cik            integer NOT NULL,
  owner_name     text NOT NULL,         -- as filed, e.g. "ARROYO MANUEL"
  owner_role     text NOT NULL,         -- e.g. "Executive Vice President", "Director"
  trade_date     date NOT NULL,
  code           char(1) NOT NULL CHECK (code IN ('P', 'S')),
  shares         double precision NOT NULL,
  price          double precision,      -- per share; a weighted average when filed as one
  shares_after   double precision,      -- held directly or indirectly after the trade
  planned        boolean NOT NULL DEFAULT false,  -- under a Rule 10b5-1 trading plan
  after_exercise boolean NOT NULL DEFAULT false,  -- a sale of shares just received from options
  PRIMARY KEY (accession_no, seq)
);
CREATE INDEX insider_trades_cik ON insider_trades (cik, trade_date DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON insider_trades TO web_ro;
  END IF;
END $$;
