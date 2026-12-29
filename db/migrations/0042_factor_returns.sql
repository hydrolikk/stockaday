-- The Fama-French five factors, daily (SPEC §2.8, §6.7): what broad groups of US stocks earned each
-- session, from the Kenneth R. French Data Library. `python -m jobs.scores` replaces the rows every
-- week (the library revises its history) and compares each stock with them. Returns are fractions:
-- 0.01 is 1%. The library lets us publish statistics made from its data but not the data itself, so
-- this table stays closed to web_ro (PRIVATE_TABLES, jobs/health.py): pages only get the results.
CREATE TABLE factor_returns (
  session_date  date PRIMARY KEY,
  market        double precision NOT NULL,  -- the US market above one-month Treasury bills (Mkt-RF)
  size          double precision NOT NULL,  -- small companies less large ones (SMB)
  value         double precision NOT NULL,  -- cheap against book value less expensive (HML)
  profitability double precision NOT NULL,  -- robust profits less weak ones (RMW)
  investment    double precision NOT NULL,  -- slow-growing assets less fast-growing (CMA)
  cash          double precision NOT NULL   -- one-month Treasury bills (RF)
);
