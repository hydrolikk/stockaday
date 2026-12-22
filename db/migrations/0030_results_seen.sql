-- The results reveal (SPEC §5.11): the homepage shows a player's newly scored calls once. This is
-- the pick_results.resolved_at of the last result they were shown; anything scored after it is
-- new. Existing players start from now, and new accounts from the day they join, so nobody is
-- shown a history of old results. The website updates it (web_app may already update app_users).
ALTER TABLE app_users ADD COLUMN results_seen_at timestamptz NOT NULL DEFAULT now();
