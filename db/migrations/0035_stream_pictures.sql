-- Streamers' pictures (SPEC §5.11): up to two, shown on each side of the page, on the streamer's
-- own screen only, for the people who watch their stream. The browser shrinks a picture before
-- sending it, and the website deletes both when the Streamer plan ends. The show_pictures switch
-- hides them without deleting them.

CREATE TABLE stream_pictures (
  user_id    text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  side       text NOT NULL CHECK (side IN ('left', 'right')),
  mime       text NOT NULL CHECK (mime IN ('image/webp', 'image/png', 'image/jpeg')),
  width      integer NOT NULL CHECK (width > 0),
  height     integer NOT NULL CHECK (height > 0),
  bytes      bytea NOT NULL CHECK (length(bytes) <= 700000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, side)
);

ALTER TABLE app_users ADD COLUMN show_pictures boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON stream_pictures TO web_app;
  END IF;
END $$;
