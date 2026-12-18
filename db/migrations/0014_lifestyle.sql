-- The Lifestyle page (SPEC §5.10): curated books, vests and flights, each with a link to a shop.
-- An admin edits the list at /admin/lifestyle (through web_app); the page reads it through
-- web_ro. The site adds the affiliate tag to Amazon and Booking.com links when it shows them
-- (web/lib/affiliate.ts), so the stored link is the plain one, or a tracking link pasted as is.

CREATE TABLE lifestyle_items (
  item_id    serial PRIMARY KEY,
  category   text NOT NULL CHECK (category IN ('books', 'vests', 'flights')),
  title      text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  subtitle   text NOT NULL DEFAULT '' CHECK (length(subtitle) <= 120),  -- author, brand or country
  note       text NOT NULL DEFAULT '' CHECK (length(note) <= 300),      -- our own one or two lines
  url        text CHECK (url IS NULL OR url ~ '^https://'),             -- no link: not shown
  position   integer NOT NULL DEFAULT 0,                                -- order within the category
  visible    boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lifestyle_items_order ON lifestyle_items (category, position, item_id);

-- A starting list. Vests link to an Amazon search for the brand. Destinations start hidden with
-- no link: paste each one's flight search from Booking.com in the admin, then show it.
INSERT INTO lifestyle_items (category, title, subtitle, note, url, position) VALUES
  ('vests', 'Arc''teryx', 'Atom and Cerium vests', 'The technical pick: light, warm and quiet on the logo.',
   'https://www.amazon.com/s?k=arcteryx+vest', 1),
  ('vests', 'Patagonia', 'Better Sweater and Nano Puff vests', 'The classic layer over a shirt.',
   'https://www.amazon.com/s?k=patagonia+vest', 2),
  ('vests', 'Columbia', 'Fleece and puffer vests', 'The same look for less.',
   'https://www.amazon.com/s?k=columbia+vest', 3),
  ('vests', 'The North Face', 'Fleece and down vests', 'A warmer option for winter.',
   'https://www.amazon.com/s?k=the+north+face+vest', 4);

INSERT INTO lifestyle_items (category, title, subtitle, note, url, position, visible) VALUES
  ('flights', 'New York', 'United States', 'Wall Street and the NYSE.', NULL, 1, false),
  ('flights', 'London', 'United Kingdom', 'The City and Canary Wharf.', NULL, 2, false),
  ('flights', 'Tokyo', 'Japan', 'Marunouchi and the Tokyo Stock Exchange.', NULL, 3, false),
  ('flights', 'Toronto', 'Canada', 'Bay Street and the TSX.', NULL, 4, false),
  ('flights', 'San Francisco', 'United States', 'Venture capital and big tech.', NULL, 5, false),
  ('flights', 'Los Angeles', 'United States', 'Private equity on the West Coast.', NULL, 6, false),
  ('flights', 'Miami', 'United States', 'Brickell, the new hedge fund hub.', NULL, 7, false),
  ('flights', 'Dubai', 'United Arab Emirates', 'The DIFC.', NULL, 8, false),
  ('flights', 'Geneva', 'Switzerland', 'Private banking and commodity trading.', NULL, 9, false),
  ('flights', 'Zurich', 'Switzerland', 'Paradeplatz and the big Swiss banks.', NULL, 10, false),
  ('flights', 'Singapore', 'Singapore', 'Asia''s wealth management hub.', NULL, 11, false),
  ('flights', 'Hong Kong', 'China', 'Central and the HKEX.', NULL, 12, false);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON lifestyle_items TO web_app;
    GRANT USAGE ON SEQUENCE lifestyle_items_item_id_seq TO web_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_ro') THEN
    GRANT SELECT ON lifestyle_items TO web_ro;
  END IF;
END $$;
