"""What the model robots see (SPEC §5.11): signals built from split-adjusted closes only.

Everything works on a wide frame of log closes (sessions × stocks) on the S&P 500 calendar, so
one function serves both the training panel (every stock) and a single pick (one column). A value
at session t uses closes up to t only.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd

YEAR = 252
VOL_WINDOW = 63
MIN_HISTORY = 260  # sessions a stock needs before any signal is defined

# Local linear trend (Kalman filter) on the log price, noises in units of the stock's daily
# variance, so the gains are the same for every stock: level noise, slope noise, observation.
KALMAN_Q_LEVEL = 0.05
KALMAN_Q_SLOPE = 0.0005
KALMAN_R = 1.0

FEATURES = (
    "z1",  # last day's move / daily volatility
    "z5",  # last 5 sessions' move / its volatility
    "z21",  # last 21 sessions' move / its volatility
    "rel5",  # 5-session move against the S&P 500's, / the stock's volatility
    "mkt5",  # the S&P 500's last 5 sessions / its volatility
    "mom",  # log return from 252 to 21 sessions ago (12-1 momentum)
    "high",  # log distance below the 52-week closing high (<= 0)
    "ma200",  # log distance from the 200-day average
    "vol",  # log of yearly volatility
    "kdev",  # log price minus the Kalman level / daily volatility
    "kslope",  # Kalman slope over a month / monthly volatility
)


def kalman_trend(logp: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Filtered level and slope of a local linear trend, per column, no look-ahead.

    State [level, slope], level_t = level_{t-1} + slope_{t-1} + noise, slope random walk;
    observed log price = level + noise. Missing prices skip the update (predict only).
    """
    n, k = logp.shape
    level = np.full((n, k), np.nan)
    slope = np.full((n, k), np.nan)
    x0 = np.zeros(k)
    x1 = np.zeros(k)
    p00 = np.full(k, np.inf)
    p01 = np.zeros(k)
    p11 = np.zeros(k)
    started = np.zeros(k, bool)
    for t in range(n):
        y = logp[t]
        seen = np.isfinite(y)
        new = seen & ~started
        # First price: level there, slope 0 with a wide prior.
        x0[new], x1[new] = y[new], 0.0
        p00[new], p01[new], p11[new] = KALMAN_R, 0.0, 0.01
        started |= new
        go = started & ~new
        # Predict: x = F x, P = F P F' + Q with F = [[1, 1], [0, 1]].
        x0[go] = x0[go] + x1[go]
        a00 = p00 + 2 * p01 + p11 + KALMAN_Q_LEVEL
        a01 = p01 + p11
        a11 = p11 + KALMAN_Q_SLOPE
        p00 = np.where(go, a00, p00)
        p01 = np.where(go, a01, p01)
        p11 = np.where(go, a11, p11)
        # Update with the observation where there is one.
        u = go & seen
        s = p00[u] + KALMAN_R
        g0, g1 = p00[u] / s, p01[u] / s
        e = y[u] - x0[u]
        x0[u] += g0 * e
        x1[u] += g1 * e
        q00, q01, q11 = p00[u], p01[u], p11[u]
        p00[u] = (1 - g0) * q00
        p01[u] = (1 - g0) * q01
        p11[u] = q11 - g1 * q01
        level[t, started] = x0[started]
        slope[t, started] = x1[started]
    return level, slope


def _log(f: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame(np.log(f.to_numpy(float)), index=f.index, columns=f.columns)


def build(closes: pd.DataFrame, market: pd.Series) -> dict[str, pd.DataFrame]:
    """Every feature as a frame shaped like `closes` (sessions × stocks)."""
    logp = _log(closes.where(closes > 0))
    r = logp.diff()
    sd = r.rolling(VOL_WINDOW, min_periods=50).std()
    sd = sd.where(sd > 0)
    mk = market.reindex(closes.index)
    m = pd.Series(np.log(mk.where(mk > 0).to_numpy(float)), index=closes.index)
    mr = m.diff()
    msd = mr.rolling(VOL_WINDOW, min_periods=50).std()
    m5 = m - m.shift(5)
    d5 = logp - logp.shift(5)
    count = logp.notna().rolling(YEAR + 8, min_periods=1).sum()
    enough = count >= MIN_HISTORY
    level, slope = kalman_trend(logp.to_numpy(float))
    level_f = pd.DataFrame(level, index=closes.index, columns=closes.columns)
    slope_f = pd.DataFrame(slope, index=closes.index, columns=closes.columns)
    out = {
        "z1": r / sd,
        "z5": d5 / (sd * math.sqrt(5)),
        "z21": (logp - logp.shift(21)) / (sd * math.sqrt(21)),
        "rel5": d5.sub(m5, axis=0) / (sd * math.sqrt(5)),
        "mkt5": pd.DataFrame(
            np.repeat((m5 / (msd * math.sqrt(5))).to_numpy()[:, None], closes.shape[1], 1),
            index=closes.index,
            columns=closes.columns,
        ),
        "mom": (logp.shift(21) - logp.shift(YEAR)).clip(-2, 2),
        "high": logp - logp.rolling(YEAR, min_periods=200).max(),
        "ma200": logp - _log(closes.rolling(200, min_periods=180).mean()),
        "vol": _log(sd * math.sqrt(YEAR)),
        "kdev": (logp - level_f) / sd,
        "kslope": slope_f * 21 / (sd * math.sqrt(21)),
    }
    return {k: v.where(enough) for k, v in out.items()}


def labels(closes: pd.DataFrame, calendar: pd.DatetimeIndex, days: int) -> pd.DataFrame:
    """1 if the close `days` calendar days later (the vote's end session) is higher, 0 if lower,
    NaN if equal or unknown. Same windows as the vote scoring (SPEC §5.11)."""
    dates = calendar.to_numpy()
    end = np.searchsorted(dates, dates + np.timedelta64(days + 1, "D"), side="left") - 1
    filled = closes.ffill(limit=5).to_numpy(float)
    later = np.full(filled.shape, np.nan)
    ok = end < len(dates)
    # The last session's window must be complete: the calendar must reach start + days.
    complete = ok & (dates + np.timedelta64(days, "D") <= dates[-1])
    later[complete] = filled[end[complete]]
    now = closes.to_numpy(float)
    y = np.where(later > now, 1.0, np.where(later < now, 0.0, np.nan))
    return pd.DataFrame(y, index=closes.index, columns=closes.columns)
