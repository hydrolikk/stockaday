-- Risk and outlook (SPEC §6.7): the models `python -m jobs.scores` computes every week for
-- every active stock. scores: one JSON document per stock (Altman, Piotroski, Beneish, market
-- risk, factor percentiles, reverse DCF, trend), each part with its status and inputs. Only
-- members see it on the website.
CREATE TABLE stock_scores (
  security_id   integer PRIMARY KEY REFERENCES securities,
  as_of_session date NOT NULL,
  scores        jsonb NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- The models read four new statement items (retained earnings, SG&A, net property and
-- equipment, capital spending): the next jobs.sec run downloads every company's facts again,
-- as `python -m jobs.sec --refetch-facts` would.
UPDATE sec_companies SET needs_facts = true;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON stock_scores TO web_ro;
  END IF;
END $$;
