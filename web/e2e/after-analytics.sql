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

-- Run after jobs.scores. The seed's few fake statements leave most risk and outlook models
-- without data, so KO gets a full fake document (SPEC §6.7) to show every card. All figures are
-- made up.
UPDATE stock_scores SET scores = '{
  "as_of": "2026-12-11",
  "period": {"fy0": 2025, "fy0_end": "2025-12-31", "ttm_end": "2026-09-30"},
  "altman": {"status": "ok", "model": "z2", "z": 3.214, "zone": "safe", "safe": 2.6,
    "distress": 1.1, "parts": {"x1": 0.041, "x2": 0.512, "x3": 0.118, "x4": 0.402}},
  "piotroski": {"status": "ok", "score": 7, "band": "strong", "signals": {
    "roa_positive": true, "cfo_positive": true, "roa_up": true, "cfo_above_income": true,
    "leverage_down": false, "current_ratio_up": true, "no_new_shares": true,
    "gross_margin_up": false, "asset_turnover_up": true}},
  "beneish": {"status": "ok", "m": -2.61, "flag": false, "threshold": -1.78, "indices": {
    "dsri": 0.98, "gmi": 1.01, "aqi": 1.03, "sgi": 1.04, "depi": 0.99, "sgai": 1.02,
    "tata": -0.031, "lvgi": 0.97}, "neutral": []},
  "risk": {"status": "ok", "obs": 756, "var95": -0.0152, "cvar95": -0.0231, "downside": 0.112,
    "sigma_3m": 0.121, "sigma_1y": 0.158, "regime_ratio": 0.766, "regime": "calm",
    "worst_day": -0.0544},
  "factors": {
    "value": {"status": "ok", "pct": 38.0, "peers": 1820, "parts": {
      "earnings_yield": {"value": 0.0412, "pct": 41.0}, "sales_yield": {"value": 0.168, "pct": 22.5},
      "book_to_market": {"value": 0.089, "pct": 18.0}, "fcf_yield": {"value": 0.037, "pct": 52.0}}},
    "quality": {"status": "ok", "pct": 86.5, "peers": 1795, "parts": {
      "gross_profitability": {"value": 0.284, "pct": 81.0}, "roa": {"value": 0.108, "pct": 88.0},
      "cash_conversion": {"value": 0.012, "pct": 61.0}, "low_leverage": {"value": -0.402, "pct": 30.0}}},
    "momentum": {"status": "ok", "pct": 57.0, "peers": 1902, "parts": {
      "momentum_12_1": {"value": 0.094, "pct": 57.0}}},
    "low_volatility": {"status": "ok", "pct": 91.0, "peers": 1902, "parts": {
      "low_vol": {"value": -0.158, "pct": 91.0}}}
  },
  "dcf": {"status": "ok", "implied_growth": 0.0612, "discount_rate": 0.0595, "risk_free": 0.043,
    "equity_premium": 0.05, "terminal_growth": 0.025, "years": 10, "fcf": 9800000000,
    "ev": 310000000000},
  "trend": {"status": "ok", "years": [
    {"fy": 2025, "revenue": 47100000000, "growth": 0.031, "op_margin": 0.298, "net_margin": 0.231, "fcf": 9800000000},
    {"fy": 2024, "revenue": 45680000000, "growth": 0.029, "op_margin": 0.215, "net_margin": 0.231, "fcf": 4700000000},
    {"fy": 2023, "revenue": 44390000000, "growth": 0.064, "op_margin": 0.247, "net_margin": 0.234, "fcf": 9750000000},
    {"fy": 2022, "revenue": 41720000000, "growth": null, "op_margin": 0.255, "net_margin": 0.226, "fcf": 9530000000}],
    "cagr": 0.0413, "pace": "slowing", "margin_change": 0.043}
}'::jsonb
WHERE security_id = 1;
