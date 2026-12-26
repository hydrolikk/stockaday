-- Players that a player blocked (SPEC §5.11), written by the website: the blocked player's name,
-- results and invitations no longer show to the one who blocked them, and they cannot join that
-- player's private leaderboard. They are not told. Deleting either account deletes the row.

CREATE TABLE player_blocks (
  user_id    text NOT NULL REFERENCES app_users ON DELETE CASCADE, -- who blocked
  blocked_id text NOT NULL REFERENCES app_users ON DELETE CASCADE, -- whom
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, blocked_id),
  CHECK (user_id <> blocked_id)
);

CREATE INDEX player_blocks_blocked ON player_blocks (blocked_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, DELETE ON player_blocks TO web_app;
  END IF;
END $$;
