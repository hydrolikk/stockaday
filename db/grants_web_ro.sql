-- Read-only access for the website role (SPEC §3, M8). Run as the jobs role (the owner of the
-- tables) after restoring a dump with --no-acl, and whenever `python -m jobs.health` reports
-- that web_ro cannot read a table. Safe to run again.
--
--   psql "$DATABASE_URL" -f db/grants_web_ro.sql
--
-- Create web_ro itself with SQL (see docs/DEPLOY.md) rather than in the Neon console, which
-- may give its roles wider rights. Either way, `python -m jobs.health` checks every night that
-- web_ro can write to no table.

GRANT USAGE ON SCHEMA public TO web_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO web_ro;
-- Except people's data (migration 0039) and factor_returns, which we may not republish (0042): the
-- same list as PRIVATE_TABLES in jobs/health.py.
REVOKE SELECT ON
  app_users, app_settings, invites, stripe_events, rate_limits,
  pick_votes, xp_adjustments, achievement_awards, player_stats, player_xp, xp_events, xp_ledger,
  private_boards, private_board_members, private_board_invites,
  watchlist, stream_links, stream_pictures, name_reports, player_blocks,
  factor_returns
  FROM web_ro;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO web_ro; -- pick_eligible(d)
-- Functions that later migrations create (run by this same role) follow suit. Tables do not: a
-- migration opens each one that the pages may read.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM web_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO web_ro;
-- Belt and braces: no write privilege, whatever was granted before.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM web_ro;
