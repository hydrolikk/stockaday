-- Milestone 7: news headlines (red dots). See SPEC.md §2.4 and §3.4.
-- By design there is no column for an article's text or summary: only the headline, source,
-- time and link are stored (CLAUDE.md; the schema test checks this).
CREATE TABLE news_articles (
  article_id   bigserial PRIMARY KEY,
  security_id  integer NOT NULL REFERENCES securities,
  provider     text NOT NULL,              -- 'finnhub'
  provider_id  text,
  published_at timestamptz NOT NULL,
  headline     text NOT NULL,
  headline_key text NOT NULL,              -- normalized headline, for de-duplication
  source       text NOT NULL,
  url          text NOT NULL,
  session_date date NOT NULL,              -- SPEC §6.1
  fetched_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (security_id, url),
  UNIQUE (security_id, session_date, headline_key)
);
CREATE INDEX news_articles_session ON news_articles (security_id, session_date);
CREATE INDEX news_articles_published ON news_articles (published_at);

-- What has been fetched per stock: news is complete from backfilled_from to fetched_through.
CREATE TABLE news_fetch_status (
  security_id          integer PRIMARY KEY REFERENCES securities,
  backfilled_from      date,
  fetched_through      date,
  last_attempt_at      timestamptz,
  consecutive_failures integer NOT NULL DEFAULT 0,
  last_error           text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON news_articles, news_fetch_status TO web_ro;
  END IF;
END $$;
