-- The provider's own sector and industry (Yahoo: Morningstar's classification), shown next to
-- our SIC-based sector (SPEC §5.3, §6.2). Fetched by jobs.stats about monthly for every stock.
ALTER TABLE provider_fundamentals ADD COLUMN sector text, ADD COLUMN industry text;
