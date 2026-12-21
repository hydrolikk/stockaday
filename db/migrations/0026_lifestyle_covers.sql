-- Book covers on the Lifestyle page (SPEC §5.10). By default the page shows the Amazon cover of
-- the product in the book's link (its ASIN); cover_url replaces it when the admin pastes one.
ALTER TABLE lifestyle_items
  ADD COLUMN cover_url text CHECK (cover_url IS NULL OR cover_url ~ '^https://');
