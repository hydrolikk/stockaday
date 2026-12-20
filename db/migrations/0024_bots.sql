-- Robot players (SPEC §5.11): 100 accounts that `python -m jobs.bots` creates and that vote at
-- random on most days, so the leaderboards and the crowd's totals have life in them. They are
-- shown as robots everywhere their name is (a robot icon, "Robot player" on their profile, and a
-- line on the leaderboard), rank with everyone and earn XP and achievements like anyone. They
-- cannot sign in: their ids are not Neon Auth ids.

ALTER TABLE app_users
  ADD COLUMN is_bot          boolean NOT NULL DEFAULT false,
  ADD COLUMN bot_vote_chance real CHECK (bot_vote_chance > 0 AND bot_vote_chance <= 1),
  ADD COLUMN bot_style       text CHECK (bot_style IN ('up', 'down', 'random')),
  ADD CONSTRAINT app_users_bot_fields
    CHECK (is_bot = (bot_vote_chance IS NOT NULL AND bot_style IS NOT NULL));
