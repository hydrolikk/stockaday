-- Leaderboard seasons (SPEC §5.11): each piece of XP with the day it was earned, so the XP board
-- can be cut by calendar quarter. A vote's 10 XP (shared/xp.json "vote") is earned on its pick
-- day; an award for a scored vote (right, contrarian, right_streak) on the day of the close that
-- decided it; a streak award (horizon 0) on its day. The jobs write nothing new: this is a view.

CREATE VIEW xp_ledger AS
SELECT v.user_id, v.pick_date AS earned_on, 10 AS xp
FROM pick_votes v
UNION ALL
SELECT e.user_id,
       CASE WHEN e.horizon_days = 0 THEN e.pick_date ELSE coalesce(r.end_session, e.pick_date) END,
       e.xp
FROM xp_events e
LEFT JOIN pick_results r ON r.pick_date = e.pick_date AND r.horizon_days = e.horizon_days;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT ON xp_ledger TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON xp_ledger TO web_ro;
  END IF;
END $$;
