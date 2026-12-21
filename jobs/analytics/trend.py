"""Where the price sits (SPEC §6.3, metric 8) and market breadth (SPEC §6.9). Pure functions.

Both use the total-return index (dividends reinvested), so an ex-dividend day is not a fall.
For one stock it is rescaled to end at the last close, so its averages read as prices.

The trend phase follows the stage analysis of Weinstein (1988), as Minervini (2013) applies
it: above a rising long average is an uptrend, below a falling one a downtrend.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

YEAR = 252
SLOPE_LAG = 21  # the 200-day average against its value a month ago
MIN_OBS = YEAR - 1 + SLOPE_LAG  # enough for every figure of the latest session
BREADTH_SESSIONS = 260  # sessions of market breadth rewritten each night
NEW_HIGH_MIN_OBS = 200  # a stock needs this many closes in the year to make a "new high"
MAX_DAILY_MOVE = 0.5  # bigger is bad data (as in the sector index)


def _phase(price: pd.Series, ma150: pd.Series, ma200: pd.Series, slope: pd.Series) -> pd.Series:
    up = (price > ma150) & (ma150 > ma200) & (slope > 0)
    down = (price < ma150) & (ma150 < ma200) & (slope < 0)
    out = pd.Series("sideways", index=price.index)
    out[up] = "up"
    out[down] = "down"
    return out.where(slope.notna())


def price_trend(px: pd.Series) -> dict[str, Any]:
    """The latest price against its 50-, 150- and 200-day averages, the 52-week range, the
    12-month return, and how long the current phase has lasted. `px` is on the stock's own
    sessions."""
    px = px.dropna()
    n = len(px)
    if n < MIN_OBS:
        return {"status": "insufficient", "obs": n, "min_obs": MIN_OBS}
    ma50 = px.rolling(50).mean()
    ma150 = px.rolling(150).mean()
    ma200 = px.rolling(200).mean()
    slope = ma200 / ma200.shift(SLOPE_LAG) - 1.0
    phase = _phase(px, ma150, ma200, slope)
    now = str(phase.iloc[-1])
    run = phase.iloc[::-1]
    same = int((run != now).to_numpy().argmax()) if (run != now).any() else len(run)
    year = px.iloc[-YEAR:]
    last = float(px.iloc[-1])
    hi, lo = float(year.max()), float(year.min())
    step = list(range(n - 1, n - YEAR - 1, -5))[::-1]
    return {
        "status": "ok",
        "obs": n,
        "close": last,
        "ma50": float(ma50.iloc[-1]),
        "ma150": float(ma150.iloc[-1]),
        "ma200": float(ma200.iloc[-1]),
        "ma200_change": float(slope.iloc[-1]),
        "high_52w": hi,
        "low_52w": lo,
        "below_high": last / hi - 1.0,
        "above_low": last / lo - 1.0,
        "return_12m": last / float(px.iloc[-YEAR - 1]) - 1.0 if n > YEAR else None,
        "phase": now,
        # Sessions in a row in this phase, up to the history we have (`since` marks a lower bound).
        "phase_sessions": same,
        "phase_since": phase.index[-same].date().isoformat() if same < len(run) else None,
        "series": [
            [
                px.index[i].date().isoformat(),
                float(px.iloc[i]),
                float(ma50.iloc[i]),
                float(ma200.iloc[i]),
            ]
            for i in step
        ],
    }


def breadth(prices: dict[Any, pd.Series], calendar: pd.DatetimeIndex) -> pd.DataFrame:
    """Per session, over every stock with a price that day (delisted ones included): how many
    closed above their 50- and 200-day averages, at a 52-week closing high or low, up or down.

    `prices` are total-return indexes on each stock's own sessions. Rows for the last
    BREADTH_SESSIONS sessions of `calendar`.
    """
    sessions = calendar[-(BREADTH_SESSIONS + YEAR) :]
    if len(sessions) == 0 or not prices:
        return pd.DataFrame()
    start = sessions[0]
    df = pd.DataFrame(
        {k: s.loc[s.index >= start] for k, s in prices.items() if len(s) and s.index[-1] >= start}
    ).reindex(sessions)
    values = df.to_numpy(float)
    change = values[1:] / values[:-1] - 1.0
    bad = np.abs(change) > MAX_DAILY_MOVE
    r = pd.DataFrame(
        np.vstack([np.full((1, values.shape[1]), np.nan), change]),
        index=df.index,
        columns=df.columns,
    )
    r[
        pd.DataFrame(
            np.vstack([np.zeros((1, values.shape[1]), bool), bad]),
            index=df.index,
            columns=df.columns,
        )
    ] = np.nan
    ma50 = df.rolling(50, min_periods=50).mean()
    ma200 = df.rolling(200, min_periods=200).mean()
    hi = df.rolling(YEAR, min_periods=NEW_HIGH_MIN_OBS).max()
    lo = df.rolling(YEAR, min_periods=NEW_HIGH_MIN_OBS).min()
    priced = df.notna()
    out = pd.DataFrame(
        {
            "stocks": priced.sum(axis=1),
            "n50": (priced & ma50.notna()).sum(axis=1),
            "above50": (df > ma50).sum(axis=1),
            "n200": (priced & ma200.notna()).sum(axis=1),
            "above200": (df > ma200).sum(axis=1),
            "n_hl": (priced & hi.notna()).sum(axis=1),
            "new_highs": ((df >= hi) & hi.notna()).sum(axis=1),
            "new_lows": ((df <= lo) & lo.notna()).sum(axis=1),
            "advancers": (r > 0).sum(axis=1),
            "decliners": (r < 0).sum(axis=1),
            "unchanged": (r == 0).sum(axis=1),
        }
    ).iloc[-BREADTH_SESSIONS:]
    return out[out["stocks"] > 0].astype(int)
