-- Achievements are worth XP by difficulty (SPEC §5.11): easy 25, medium 75, hard 200, super hard
-- 500 (ACHIEVEMENT_XP in web/lib/achievements.ts). The rules live in the website, so the website
-- records each award here when it works out a player's achievements: on their account page or
-- profile, and for every player after the nightly job's revalidate call. An award is never taken
-- back. earned_on is the day it was recorded, which sets its season; it is NULL for the
-- achievements players had already earned before achievements gave XP, which count towards their
-- total and level but towards no season.

CREATE TABLE achievement_awards (
  user_id    text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  code       text NOT NULL CHECK (code ~ '^[a-z0-9-]{1,40}$'),
  xp         integer NOT NULL CHECK (xp >= 0),
  earned_on  date,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code)
);

-- Players who were here before: their first awards are the backfill (earned_on NULL). Accounts
-- created from now on start with it done.
ALTER TABLE app_users ADD COLUMN achievement_backfill boolean NOT NULL DEFAULT true;
ALTER TABLE app_users ALTER COLUMN achievement_backfill SET DEFAULT false;

CREATE OR REPLACE VIEW player_xp AS
SELECT u.user_id,
       (coalesce(v.n, 0) * 10 + coalesce(e.xp, 0) + coalesce(a.xp, 0) + coalesce(h.xp, 0))::integer AS xp
FROM app_users u
LEFT JOIN (SELECT user_id, count(*) AS n FROM pick_votes GROUP BY user_id) v USING (user_id)
LEFT JOIN (SELECT user_id, sum(xp) AS xp FROM xp_events GROUP BY user_id) e USING (user_id)
LEFT JOIN xp_adjustments a USING (user_id)
LEFT JOIN (SELECT user_id, sum(xp) AS xp FROM achievement_awards GROUP BY user_id) h USING (user_id);

-- A backfilled award has no day: the lifetime board counts it, a season's never does.
CREATE OR REPLACE VIEW xp_ledger AS
SELECT v.user_id, v.pick_date AS earned_on, 10 AS xp
FROM pick_votes v
UNION ALL
SELECT e.user_id,
       CASE WHEN e.horizon_days = 0 THEN e.pick_date ELSE coalesce(r.end_session, e.pick_date) END,
       e.xp
FROM xp_events e
LEFT JOIN pick_results r ON r.pick_date = e.pick_date AND r.horizon_days = e.horizon_days
UNION ALL
SELECT a.user_id, (a.set_at AT TIME ZONE 'UTC')::date, a.xp
FROM xp_adjustments a
UNION ALL
SELECT h.user_id, h.earned_on, h.xp
FROM achievement_awards h;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT ON achievement_awards TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON achievement_awards TO web_ro;
  END IF;
END $$;
