-- Streaming channels (SPEC §5.11): a player links their Twitch or Kick channel by signing in to
-- it (OAuth), so the channel is proven theirs. Only the channel's id and name are kept, never a
-- token: the website revokes the token right after reading them. A channel belongs to one
-- account at a time. The leaderboard and the player's profile show an icon linking to it.

CREATE TABLE stream_links (
  user_id    text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  platform   text NOT NULL CHECK (platform IN ('twitch', 'kick')),
  channel_id text NOT NULL,                 -- the platform's own user id
  channel    text NOT NULL CHECK (channel ~ '^[A-Za-z0-9_-]{1,40}$'),  -- login (Twitch) or slug (Kick)
  linked_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, platform),
  UNIQUE (platform, channel_id)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON stream_links TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON stream_links TO web_ro;
  END IF;
END $$;
