-- The Lifestyle page's categories (SPEC §5.10), editable at /admin/lifestyle like its items. Until
-- now the three groups were fixed in the site's code and in a CHECK. Each has its own page at
-- /lifestyle/<slug>; the slug comes from the first name and stays when the name changes, so links
-- to it keep working.
CREATE TABLE lifestyle_categories (
  slug       text PRIMARY KEY CHECK (length(slug) <= 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  intro      text NOT NULL DEFAULT '' CHECK (length(intro) <= 160),
  button     text NOT NULL DEFAULT 'Shop' CHECK (length(button) BETWEEN 1 AND 24),  -- "Shop" on Amazon
  image      text NOT NULL DEFAULT 'photo' CHECK (image IN ('cover', 'photo', 'none')),  -- 2:3, square or no picture
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO lifestyle_categories (slug, name, intro, button, image, position) VALUES
  ('books', 'Books', 'On markets, money and the people behind them.', 'Buy', 'cover', 1),
  ('clothing', 'Clothing', 'The sleeveless layer of finance, by brand.', 'Shop', 'photo', 2),
  ('flights', 'Flights', 'To the world’s financial centres.', 'Find flights', 'none', 3);

-- The vests become the first clothing.
ALTER TABLE lifestyle_items DROP CONSTRAINT lifestyle_items_category_check;
UPDATE lifestyle_items SET category = 'clothing' WHERE category = 'vests';
ALTER TABLE lifestyle_items
  ADD CONSTRAINT lifestyle_items_category_fkey FOREIGN KEY (category) REFERENCES lifestyle_categories (slug);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON lifestyle_categories TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON lifestyle_categories TO web_ro;
  END IF;
END $$;
