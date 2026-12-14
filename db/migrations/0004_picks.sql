-- Milestone 5: the stock of the day. See SPEC.md §3.5 and §4.2.

CREATE TABLE stock_of_the_day (
  pick_date   date PRIMARY KEY,                -- UTC date
  security_id integer NOT NULL REFERENCES securities,
  method      text NOT NULL CHECK (method IN ('random','fallback_hash','manual')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_of_the_day_security ON stock_of_the_day (security_id, pick_date);

-- The stocks eligible on pick date d, sorted by security_id (SPEC §4.2). The job and the
-- website both call this, so the fallback pick is the same in Python and TypeScript.
-- Only sessions before d count: d's own session hasn't closed when d starts (UTC).
-- jit = off: compiling this query costs more than running it (~10 ms against ~20 ms).
CREATE FUNCTION pick_eligible(d date) RETURNS TABLE (security_id integer)
LANGUAGE sql STABLE SET jit = off AS $$
  WITH recent AS (
    SELECT b.session_date FROM benchmark_prices b
    WHERE b.symbol = '^GSPC' AND b.session_date < d
    ORDER BY b.session_date DESC LIMIT 5
  ), window_start AS (SELECT min(session_date) AS since FROM recent)
  SELECT s.security_id
  FROM securities s, window_start w
  WHERE s.is_active
    -- A price in the last 5 sessions: not halted or stale.
    AND EXISTS (SELECT 1 FROM daily_prices p
                WHERE p.security_id = s.security_id
                  AND p.session_date >= w.since AND p.session_date < d)
    -- First stored price at least a year before d.
    AND LEAST((SELECT min(wp.week_end) FROM weekly_prices wp
               WHERE wp.security_id = s.security_id),
              (SELECT min(p.session_date) FROM daily_prices p
               WHERE p.security_id = s.security_id)) <= d - 365
    -- At least 252 sessions of history (stops reading at the 252nd).
    AND (EXISTS (SELECT 1 FROM weekly_prices wp WHERE wp.security_id = s.security_id)
         OR EXISTS (SELECT 1 FROM daily_prices p
                    WHERE p.security_id = s.security_id AND p.session_date < d
                    ORDER BY p.session_date DESC OFFSET 251 LIMIT 1))
    -- Not featured in the year before d.
    AND NOT EXISTS (SELECT 1 FROM stock_of_the_day k
                    WHERE k.security_id = s.security_id
                      AND k.pick_date BETWEEN d - 365 AND d - 1)
  ORDER BY s.security_id
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON stock_of_the_day TO web_ro;
    GRANT EXECUTE ON FUNCTION pick_eligible(date) TO web_ro;
  END IF;
END $$;
