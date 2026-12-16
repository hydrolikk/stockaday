-- Milestone 10: the AI-written company summary on the stock page. See SPEC.md §3.5, §6.5.

-- One row per stock and day it was written (the stock of the day, usually the evening before).
-- Our own text, written by Claude from the 10-K's business section, our stored headlines and
-- our price data; never article text (§1). inputs: what the model was given, for checking
-- a summary afterwards (counts, the 10-K's accession number, the headline ids).
CREATE TABLE stock_summaries (
  security_id  integer NOT NULL REFERENCES securities,
  written_on   date NOT NULL,                -- UTC date
  as_of_session date NOT NULL,               -- the last price session it knew
  business     text NOT NULL,                -- what the company does
  recent       text NOT NULL,                -- what has moved the stock lately
  model        text NOT NULL,
  inputs       jsonb NOT NULL,
  input_tokens  integer NOT NULL,
  output_tokens integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (security_id, written_on)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON stock_summaries TO web_ro;
  END IF;
END $$;
