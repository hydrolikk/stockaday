-- XP, levels and streaks (SPEC §5.11). Each vote is worth XP at once (the player_xp view counts
-- it); everything else is a row in xp_events, written once by the nightly `jobs.votes` from the
-- votes and their scores, which never change. player_stats holds each player's streaks as of the
-- last run. The website only reads these.

CREATE TABLE xp_events (
  user_id      text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  kind         text NOT NULL
               CHECK (kind IN ('right', 'contrarian', 'daily_streak', 'right_streak', 'milestone')),
  pick_date    date NOT NULL,                -- the pick (or, for streaks, the day) it is for
  horizon_days smallint NOT NULL DEFAULT 0   -- 7 or 90 for a vote's award, 0 for a day's
               CHECK (horizon_days IN (0, 7, 90)),
  xp           integer NOT NULL CHECK (xp > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, pick_date, horizon_days)
);

CREATE TABLE player_stats (
  user_id           text PRIMARY KEY REFERENCES app_users ON DELETE CASCADE,
  daily_streak      integer NOT NULL DEFAULT 0, -- days in a row with a vote, through yesterday
  best_daily_streak integer NOT NULL DEFAULT 0,
  right_streak      integer NOT NULL DEFAULT 0, -- 1-week calls right in a row
  best_right_streak integer NOT NULL DEFAULT 0,
  as_of             date NOT NULL,              -- the run's UTC date
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- Total XP per player: 10 per vote (shared/xp.json "vote") plus the awards.
CREATE VIEW player_xp AS
SELECT u.user_id, (coalesce(v.n, 0) * 10 + coalesce(e.xp, 0))::integer AS xp
FROM app_users u
LEFT JOIN (SELECT user_id, count(*) AS n FROM pick_votes GROUP BY user_id) v USING (user_id)
LEFT JOIN (SELECT user_id, sum(xp) AS xp FROM xp_events GROUP BY user_id) e USING (user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT ON xp_events, player_stats, player_xp TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON xp_events, player_stats, player_xp TO web_ro;
  END IF;
END $$;
