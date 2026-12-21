-- Model robot players (SPEC §5.11): ten more robots whose calls on one horizon come from a model
-- trained on the price history (`python -m jobs.bots --train`, weekly). Their style is 'model';
-- they vote every day. `bot_models` keeps each model's fitted parameters and its walk-forward
-- backtest. Only the jobs read it.
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_bot_style_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_bot_style_check
  CHECK (bot_style IN ('up', 'down', 'random', 'model'));

CREATE TABLE bot_models (
  name        text PRIMARY KEY,          -- the model's key in jobs/bots/models.py
  horizon     smallint NOT NULL CHECK (horizon IN (7, 90)),
  trained_on  date NOT NULL,             -- UTC date of the training run
  as_of       date NOT NULL,             -- the last session in the training data
  params      jsonb NOT NULL,            -- fitted coefficients and feature scaling
  backtest    jsonb NOT NULL,            -- walk-forward accuracy against "always up"
  updated_at  timestamptz NOT NULL DEFAULT now()
);
