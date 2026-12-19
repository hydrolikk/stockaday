-- A second vote on each pick: will it close higher or lower 90 days later (SPEC §5.11)? Votes
-- and scores now carry their horizon in calendar days: 7 (the week vote, every row so far) or 90.

ALTER TABLE pick_votes ADD COLUMN horizon_days smallint NOT NULL DEFAULT 7
  CHECK (horizon_days IN (7, 90));
ALTER TABLE pick_votes DROP CONSTRAINT pick_votes_pkey;
ALTER TABLE pick_votes ADD PRIMARY KEY (user_id, pick_date, horizon_days);

ALTER TABLE pick_results ADD COLUMN horizon_days smallint NOT NULL DEFAULT 7
  CHECK (horizon_days IN (7, 90));
ALTER TABLE pick_results DROP CONSTRAINT pick_results_pkey;
ALTER TABLE pick_results ADD PRIMARY KEY (pick_date, horizon_days);
