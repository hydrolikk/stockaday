-- Notifications (SPEC §5.11): the bell and /notifications. The list is not stored: the website works
-- it out from what is already here (scores, XP, awards, invitations, filings, prices, articles), so
-- the jobs write nothing new. Kept per player: how far they have read, and the switches they changed.

ALTER TABLE app_users
  -- Players who were here before start from now, and new accounts from the day they join.
  ADD COLUMN notifications_seen_at timestamptz NOT NULL DEFAULT now(),
  -- The switches that are not at their default (web/lib/notificationRules.ts): {"blog": true}.
  ADD COLUMN notify jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(notify) = 'object');

-- When a filing reached our database, up to a day after the SEC accepted it: news to a player from
-- then on. Unknown (null) for the rows stored before this migration, so nobody is told about those.
ALTER TABLE filings ADD COLUMN added_at timestamptz;
ALTER TABLE filings ALTER COLUMN added_at SET DEFAULT now();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON insider_filings, job_runs TO web_ro;
  END IF;
END $$;
