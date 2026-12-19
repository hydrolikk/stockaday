-- Watchlists (SPEC §5.12): the stocks a member follows, and which of them (at most 5) sit in the
-- comparator at the top of /watchlist. The website keeps the limits (50 stocks, 5 compared)
-- inside one transaction.

CREATE TABLE watchlist (
  user_id     text    NOT NULL REFERENCES app_users ON DELETE CASCADE,
  security_id integer NOT NULL REFERENCES securities,
  compared    boolean NOT NULL DEFAULT false,
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, security_id)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON watchlist TO web_app;
  END IF;
END $$;
