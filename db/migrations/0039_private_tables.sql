-- The website's read-only role stops reading people's data (SPEC §3): emails, votes, invitations,
-- watchlists, reports, rate limits and payments. No page needs them through it: the account pages use
-- web_app. A leak of the read-only login then exposes market data only.
--
-- New tables are closed to it until a migration opens them (GRANT SELECT ON ... TO web_ro), and
-- `python -m jobs.health` fails on a table that is neither readable nor listed as private there.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    REVOKE SELECT ON
      app_users, app_settings, invites, stripe_events, rate_limits,
      pick_votes, xp_adjustments, achievement_awards, player_stats, player_xp, xp_events, xp_ledger,
      private_boards, private_board_members, private_board_invites,
      watchlist, stream_links, stream_pictures, name_reports, player_blocks
      FROM web_ro;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM web_ro;
  END IF;
END $$;
