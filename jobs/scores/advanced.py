"""Advanced analytics (SPEC §6.7): the Sortino and Calmar ratios, and the five factors of Fama and
French. Pure numpy on daily total returns, no I/O.

Sources:
- Sortino and Price, "Performance Measurement in a Downside Risk Framework", Journal of Investing
  (1994): return above a target over the downside deviation below that target. The target is cash.
- Sharpe, "Mutual Fund Performance", Journal of Business (1966): the same over all the volatility.
- Young, "Calmar Ratio: A Smoother Tool", Futures (1991): compound yearly return over the largest
  drawdown, both over 36 months.
- Fama and French, "A Five-Factor Asset Pricing Model", Journal of Financial Economics (2015).
- Newey and West, "A Simple, Positive Semi-definite, Heteroskedasticity and Autocorrelation
  Consistent Covariance Matrix", Econometrica (1987): standard errors that allow for wild spells.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import numpy.typing as npt
import pandas as pd

from jobs.scores.models import RISK_FREE

Arr = npt.NDArray[np.float64]

WINDOW = 756  # sessions, about 3 years
MIN_OBS = 500
YEAR = 252
FACTORS = ["market", "size", "value", "profitability", "investment"]
LAGS = 5  # sessions of autocorrelation the standard errors allow for
Z95 = 1.96


def _r(x: float, digits: int = 4) -> float:
    return round(float(x), digits)


def _window(r: pd.Series, sessions: pd.DatetimeIndex) -> pd.Series:
    """The stock's returns on the last WINDOW of the given sessions."""
    return r.replace([np.inf, -np.inf], np.nan).reindex(sessions[-WINDOW:]).dropna()


# --- Sortino ----------------------------------------------------------------------------------


def _reward(x: Arr, rf: float) -> dict[str, float] | None:
    """Yearly return (arithmetic, as in portfolio.stats), Sortino and Sharpe ratios."""
    ret = float(x.mean()) * YEAR
    below = np.minimum(x - rf / YEAR, 0.0)
    downside = math.sqrt(float((below**2).mean()) * YEAR)
    vol = float(x.std(ddof=1)) * math.sqrt(YEAR)
    if downside <= 0 or vol <= 0:
        return None
    return {
        "ret": _r(ret),
        "downside": _r(downside),
        "sortino": _r((ret - rf) / downside, 3),
        "sharpe": _r((ret - rf) / vol, 3),
    }


def sortino(r: pd.Series, market: pd.Series, rf: float = RISK_FREE) -> dict[str, Any]:
    """Return above cash for each unit of downside deviation, over the last 3 years of the market's
    sessions, for the stock and for the S&P 500 since the stock's first of those sessions."""
    x = _window(r, pd.DatetimeIndex(market.index))
    if len(x) < MIN_OBS:
        return {"status": "insufficient", "obs": int(len(x))}
    m = market[market.index >= x.index[0]].dropna()
    stock = _reward(x.to_numpy(float), rf)
    index = _reward(m.to_numpy(float), rf)
    if stock is None:
        return {"status": "insufficient", "obs": int(len(x))}
    return {"status": "ok", "obs": int(len(x)), "risk_free": rf, "stock": stock, "market": index}


# --- Calmar -----------------------------------------------------------------------------------


def _drop(x: pd.Series, start: pd.Timestamp) -> dict[str, Any] | None:
    """Compound yearly return over the largest drop. x: daily returns; start: the session before
    the first of them, when the value is 1."""
    value = np.concatenate([[1.0], np.cumprod(1.0 + x.to_numpy(float))])
    days = [start, *x.index]
    peaks = np.maximum.accumulate(value)
    falls = value / peaks - 1.0
    low = int(falls.argmin())
    drop = float(falls[low])
    if drop >= 0 or value[-1] <= 0:
        return None
    high = int(value[: low + 1].argmax())
    back = np.flatnonzero(value[low:] >= value[high])
    years = (days[-1] - days[0]).days / 365.25
    growth = float(value[-1]) ** (1 / years) - 1
    return {
        "cagr": _r(growth),
        "drop": _r(drop),
        "peak": days[high].date().isoformat(),
        "low": days[low].date().isoformat(),
        "back": days[low + int(back[0])].date().isoformat() if len(back) else None,
        "calmar": _r(growth / -drop, 3),
    }


def calmar(r: pd.Series, market: pd.Series) -> dict[str, Any]:
    """The stock's compound yearly return (dividends included) over its largest drop in the last 3
    years, and the S&P 500's over the same time."""
    x = _window(r, pd.DatetimeIndex(market.index))
    if len(x) < MIN_OBS:
        return {"status": "insufficient", "obs": int(len(x))}
    before = r.index[r.index < x.index[0]]
    start = before[-1] if len(before) else x.index[0]
    stock = _drop(x, start)
    if stock is None:
        return {"status": "insufficient", "obs": int(len(x))}
    m = market[market.index >= x.index[0]].dropna()
    return {"status": "ok", "obs": int(len(x)), "stock": stock, "market": _drop(m, start)}


# --- The five factors -------------------------------------------------------------------------


def _newey_west(x: Arr, e: Arr, lags: int) -> Arr:
    """Covariance of the OLS coefficients, allowing for changing variance and `lags` of
    autocorrelation (Bartlett weights), with the small-sample factor n / (n - k)."""
    n, k = x.shape
    inv = np.linalg.inv(x.T @ x)
    xe = x * e[:, None]
    s = xe.T @ xe
    for lag in range(1, lags + 1):
        g = xe[lag:].T @ xe[:-lag]
        s += (1 - lag / (lags + 1)) * (g + g.T)
    out: Arr = inv @ s @ inv * n / (n - k)
    return out


def fama_french(r: pd.Series, factors: pd.DataFrame) -> dict[str, Any]:
    """The stock's daily return above cash regressed on the five factors, over the last 3 years the
    factors cover. Each exposure as [estimate, standard error]; alpha per year."""
    if factors.empty:
        return {"status": "missing"}
    y = _window(r, pd.DatetimeIndex(factors.index))
    if len(y) < MIN_OBS:
        return {"status": "insufficient", "obs": int(len(y))}
    f = factors.loc[y.index]
    excess = y.to_numpy(float) - f["cash"].to_numpy(float)
    x = np.column_stack([np.ones(len(y)), f[FACTORS].to_numpy(float)])
    total = float(((excess - excess.mean()) ** 2).sum())
    if total <= 0 or np.linalg.matrix_rank(x) < x.shape[1]:
        return {"status": "insufficient", "obs": int(len(y))}
    b = np.linalg.solve(x.T @ x, x.T @ excess)
    e = excess - x @ b
    se = np.sqrt(np.diag(_newey_west(x, e, LAGS)))
    return {
        "status": "ok",
        "obs": int(len(y)),
        "start": y.index[0].date().isoformat(),
        "end": y.index[-1].date().isoformat(),
        "r2": _r(1 - float((e**2).sum()) / total),
        "alpha": [_r(b[0] * YEAR), _r(se[0] * YEAR)],
        "exposures": {name: [_r(b[i], 3), _r(se[i], 3)] for i, name in enumerate(FACTORS, start=1)},
    }
