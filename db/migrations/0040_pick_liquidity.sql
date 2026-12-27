-- Keep thinly traded, penny and about-to-be-delisted stocks out of the stock of the day
-- (SPEC §4.2). Delisted stocks are already skipped (securities.is_active); this adds a
-- price and liquidity floor for the ones still listed but barely trading. The stock stays
-- in the database and its history is kept; it just can't be picked.
--
-- Rebuilds pick_eligible(d) from 0004_picks.sql with two extra rules. The job and the
-- website both call this one function, so their fallback picks still can't disagree.

CREATE OR REPLACE FUNCTION pick_eligible(d date) RETURNS TABLE (security_id integer)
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
    -- Tradeable, not about to be delisted: last close at or above $2 (sub-$2 is a
    -- minimum-bid-price delisting signal), and median daily dollar volume of at least
    -- $250,000 over the last 20 sessions (near-dead and thinly traded stocks, the ones
    -- most at risk of delisting, are skipped).
    AND (SELECT lp.close FROM daily_prices lp
         WHERE lp.security_id = s.security_id AND lp.session_date < d
         ORDER BY lp.session_date DESC LIMIT 1) >= 2
    AND (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY r.close::float8 * r.volume)
         FROM (SELECT dp.close, dp.volume FROM daily_prices dp
               WHERE dp.security_id = s.security_id AND dp.session_date < d
               ORDER BY dp.session_date DESC LIMIT 20) r) >= 250000
    -- Not featured in the year before d.
    AND NOT EXISTS (SELECT 1 FROM stock_of_the_day k
                    WHERE k.security_id = s.security_id
                      AND k.pick_date BETWEEN d - 365 AND d - 1)
  ORDER BY s.security_id
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT EXECUTE ON FUNCTION pick_eligible(date) TO web_ro;
  END IF;
END $$;
