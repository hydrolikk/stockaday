-- Reports of a player's leaderboard name (SPEC §5.11), written by the website: a signed-in player
-- says that another's name is offensive or passes for someone else, and an admin decides. One
-- report per reporter and name. A removed name cannot be picked again while its reports are here.
-- Deleting either account deletes them.

CREATE TABLE name_reports (
  report_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     text NOT NULL REFERENCES app_users ON DELETE CASCADE, -- whose name it is
  reporter_id text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  name        text NOT NULL,                                        -- as it was when reported
  reason      text NOT NULL CHECK (reason IN ('offensive', 'impersonation')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  outcome     text CHECK (outcome IN ('removed', 'kept')),          -- null: waiting for an admin
  decided_at  timestamptz,
  UNIQUE (user_id, reporter_id, name),
  CHECK (user_id <> reporter_id),
  CHECK ((outcome IS NULL) = (decided_at IS NULL))
);

CREATE INDEX name_reports_reporter ON name_reports (reporter_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE ON name_reports TO web_app;
  END IF;
END $$;
