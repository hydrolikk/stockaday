-- Managing users from the admin dashboard (SPEC §5.6): a custom title, an XP adjustment that sets
-- a player's level, suspension, signing out everywhere, and deleting an account.

ALTER TABLE app_users
  ADD COLUMN custom_title        text CHECK (char_length(custom_title) BETWEEN 1 AND 40),
  ADD COLUMN suspended_at        timestamptz,
  ADD COLUMN suspended_reason    text CHECK (char_length(suspended_reason) <= 200),
  ADD COLUMN sessions_revoked_at timestamptz;  -- sessions that began before this are signed out

-- One adjustment per player, written by the website when an admin sets a level. It is apart from
-- xp_events, which the nightly job may rebuild from the votes, so it survives a rebuild. It can
-- be negative; the website keeps the total at zero or more when it sets it.
CREATE TABLE xp_adjustments (
  user_id text PRIMARY KEY REFERENCES app_users ON DELETE CASCADE,
  xp      integer NOT NULL,
  set_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE VIEW player_xp AS
SELECT u.user_id, (coalesce(v.n, 0) * 10 + coalesce(e.xp, 0) + coalesce(a.xp, 0))::integer AS xp
FROM app_users u
LEFT JOIN (SELECT user_id, count(*) AS n FROM pick_votes GROUP BY user_id) v USING (user_id)
LEFT JOIN (SELECT user_id, sum(xp) AS xp FROM xp_events GROUP BY user_id) e USING (user_id)
LEFT JOIN xp_adjustments a USING (user_id);

-- The adjustment counts on the day it was set (seasons cut the XP board by that day).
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
FROM xp_adjustments a;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON xp_adjustments TO web_app;
    GRANT DELETE ON app_users TO web_app;  -- an admin deletes an account; its rows cascade
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON xp_adjustments TO web_ro;
  END IF;
END $$;
