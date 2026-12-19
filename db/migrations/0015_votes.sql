-- Up-or-down votes on the stock of the day and the leaderboard (SPEC §5.11). Signed-in users
-- vote once on the day's pick: will its close a week later be above or below the close before
-- the pick day? The website writes the votes and nicknames (web_app); the jobs score each pick
-- once its week is over (pick_results).

-- The name shown on the leaderboard. Until a user picks one they are "Player <player_no>".
ALTER TABLE app_users ADD COLUMN nickname text
  CHECK (nickname ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{1,18}[A-Za-z0-9]$');
ALTER TABLE app_users ADD COLUMN player_no bigserial;
CREATE UNIQUE INDEX app_users_nickname ON app_users (lower(nickname));
CREATE UNIQUE INDEX app_users_player_no ON app_users (player_no);

CREATE TABLE pick_votes (
  user_id    text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  pick_date  date NOT NULL REFERENCES stock_of_the_day,
  direction  text NOT NULL CHECK (direction IN ('up', 'down')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, pick_date)
);
CREATE INDEX pick_votes_pick_date ON pick_votes (pick_date);

-- One row per scored pick, written by `python -m jobs.votes`. start: the last session before
-- the pick date; end: the last session on or before start + 7 days. Closes are split-adjusted.
-- 'flat' (same close) and 'void' (no prices) count for nobody.
CREATE TABLE pick_results (
  pick_date     date PRIMARY KEY REFERENCES stock_of_the_day,
  security_id   integer NOT NULL REFERENCES securities,
  start_session date,
  start_close   real,
  end_session   date,
  end_close     real,
  outcome       text NOT NULL CHECK (outcome IN ('up', 'down', 'flat', 'void')),
  resolved_at   timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT ON pick_votes TO web_app;
    GRANT SELECT ON pick_results, stock_of_the_day TO web_app;
    -- New accounts take their player number from this sequence.
    GRANT USAGE ON SEQUENCE app_users_player_no_seq TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON pick_votes, pick_results TO web_ro;
  END IF;
END $$;
