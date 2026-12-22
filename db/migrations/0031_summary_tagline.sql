-- One short line on what the company does, shown under its name above the vote (SPEC §5.3, §6.5).
-- Written with the rest of the summary. Null for the summaries written before it: the page then
-- shows the start of `business`.
ALTER TABLE stock_summaries ADD COLUMN tagline text;
