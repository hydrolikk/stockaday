-- The Streamer plan (SPEC §5.6): an admin gives a player who linked their Twitch or Kick channel
-- what members have, without paying. The website clears it when the last channel is unlinked.
-- web_app already writes app_users, so it needs no new rights.
ALTER TABLE app_users ADD COLUMN streamer boolean NOT NULL DEFAULT false;
