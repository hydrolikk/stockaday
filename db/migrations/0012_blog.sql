-- The weekly blog (SPEC §5.7). jobs.blog writes one draft a week from our own data; an admin
-- edits and publishes it from /admin/articles. Articles are our own text: never article text
-- from the news (§1), only headlines named as headlines.

CREATE TABLE blog_posts (
  post_id       serial PRIMARY KEY,
  slug          text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title         text NOT NULL,
  summary       text NOT NULL DEFAULT '',      -- one or two sentences under the title
  body          text NOT NULL DEFAULT '',      -- a small Markdown subset (web/lib/markdown.tsx)
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  week_start    date,                          -- the week a generated draft covers
  week_end      date,
  tickers       text[] NOT NULL DEFAULT '{}',  -- stocks the article links to
  model         text,                          -- the model that wrote the first draft
  facts         jsonb,                         -- what the draft was written from
  input_tokens  integer,
  output_tokens integer,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz
);
-- One generated draft per week (hand-written posts have no week).
CREATE UNIQUE INDEX blog_posts_week ON blog_posts (week_end) WHERE model IS NOT NULL;
CREATE INDEX blog_posts_published ON blog_posts (published_at DESC) WHERE status = 'published';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON blog_posts TO web_app;
    GRANT USAGE ON SEQUENCE blog_posts_post_id_seq TO web_app;
  END IF;
END $$;
