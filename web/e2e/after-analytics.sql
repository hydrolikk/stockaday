-- Run after jobs.analytics. The seed has too few companies for a sector median (5 needed), so
-- BRK.B gets fake sector figures: [median, companies, BRK.B's percentile] per ratio, to show
-- the sector-standing dots (SPEC §6.4). Lower is better for the debt ratio: 43.5% against a
-- median of 37% is red.
UPDATE analytics_latest SET metrics = jsonb_set(metrics, '{ratios,sector}',
  (metrics #> '{ratios,sector}') || '{
    "roe": [0.11, 12, 80],
    "net_margin": [0.235, 12, 55],
    "debt_ratio": [0.37, 12, 75]
  }'::jsonb)
WHERE security_id = 5;
