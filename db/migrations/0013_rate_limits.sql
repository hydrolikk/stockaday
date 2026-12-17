-- Rate limits for sign-in and search (SPEC §5.6): one row per client and fixed window. The
-- client is a one-way hash of its IP address, never the address itself; rows older than a day
-- are deleted by the website as it goes.
CREATE TABLE rate_limits (
  bucket       text        NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);

CREATE INDEX rate_limits_window_start ON rate_limits (window_start);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO web_app;
  END IF;
END $$;
