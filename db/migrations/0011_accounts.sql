-- Accounts and paid access (SPEC §5.6). The website writes only these tables, through the
-- web_app role; market data stays read-only (web_ro). Logins themselves live in Neon Auth's
-- own schema (neon_auth): app_users keeps our side of each user, keyed by its user id.

CREATE TABLE app_users (
  user_id              text PRIMARY KEY,              -- Neon Auth user id
  email                text NOT NULL,
  name                 text,
  approved             boolean NOT NULL DEFAULT false, -- may subscribe (invited, or sign-ups open)
  premium_override     boolean NOT NULL DEFAULT false, -- free premium granted by an admin
  stripe_customer_id   text UNIQUE,
  subscription_id      text,
  subscription_status  text,                           -- Stripe's: active, trialing, past_due, canceled...
  current_period_end   timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  last_seen_at         timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_users_email ON app_users (lower(email));

CREATE TABLE invites (
  email      text PRIMARY KEY,                         -- stored lower-case
  invited_at timestamptz NOT NULL DEFAULT now(),
  invited_by text
);

CREATE TABLE app_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_settings (key, value) VALUES ('signups_open', 'false');

-- Stripe webhook deliveries already applied (Stripe may send one more than once).
CREATE TABLE stripe_events (
  event_id    text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE ON app_users, invites, app_settings, stripe_events TO web_app;
    GRANT DELETE ON invites TO web_app;
  END IF;
END $$;
