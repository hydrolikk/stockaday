-- Market breadth (SPEC §6.9): per session, how many stocks we follow (delisted ones included,
-- on the days they traded) closed above their 50- and 200-day averages, at a 52-week closing
-- high or low, up or down. Written by jobs.analytics, which rewrites the last 260 sessions.
CREATE TABLE market_breadth (
  session_date date PRIMARY KEY,
  stocks       integer NOT NULL,  -- stocks with a price that day
  n50          integer NOT NULL,  -- of which with a 50-day average
  above50      integer NOT NULL,
  n200         integer NOT NULL,  -- of which with a 200-day average
  above200     integer NOT NULL,
  n_hl         integer NOT NULL,  -- of which with at least 200 closes in the last 252 sessions
  new_highs    integer NOT NULL,  -- closed at their highest close of the last 252 sessions
  new_lows     integer NOT NULL,
  advancers    integer NOT NULL,  -- total return up on the day
  decliners    integer NOT NULL,
  unchanged    integer NOT NULL
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON market_breadth TO web_ro;
  END IF;
END $$;
