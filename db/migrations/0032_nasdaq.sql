-- Nasdaq-listed companies join the NYSE's (SPEC §2.1, §3.1).
ALTER TABLE securities ADD COLUMN exchange text NOT NULL DEFAULT 'NYSE'
  CHECK (exchange IN ('NYSE', 'Nasdaq'));

-- Now the NYSE rows of otherlisted.txt and every row of nasdaqlisted.txt.
ALTER TABLE directory_current ADD COLUMN exchange text NOT NULL DEFAULT 'NYSE'
  CHECK (exchange IN ('NYSE', 'Nasdaq'));

-- 'moved': the same symbol, now listed on the other exchange.
ALTER TABLE directory_changes DROP CONSTRAINT directory_changes_change_type_check;
ALTER TABLE directory_changes ADD CONSTRAINT directory_changes_change_type_check
  CHECK (change_type IN
         ('added','removed','renamed','name_changed','reclassified','moved'));

-- Companies the rules of jobs/universe/classify.py would leave out by mistake, checked against
-- their SEC filings on 2026-12-23.
INSERT INTO universe_overrides (act_symbol, action, reason)
SELECT s, 'include', 'business development company: files 10-Ks, not fund reports (N-CSR)'
FROM unnest(ARRAY['ARCC','BCIC','CGBD','FDUS','GBDC','GECC','GLAD','MFIC','NSLR','OCSL','OFS',
                  'OXSQ','PSEC','RAND','SLRC','TCPC','WHF']) s
UNION ALL
SELECT s, 'include', 'a fund until a few years ago, now a REIT that files 10-Ks'
FROM unnest(ARRAY['SELF','SEVN']) s
UNION ALL
SELECT 'PCT', 'include', 'an operating company whose units from its SPAC merger still trade'
ON CONFLICT (act_symbol) DO NOTHING;
