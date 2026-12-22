"""How a stock moves (SPEC §6.7): its beta over time, today's volatility and the shape of its
daily returns. Pure numpy on daily total returns, no I/O.

Sources:
- Kalman, "A New Approach to Linear Filtering and Prediction Problems" (1960); the time-varying
  beta as a random walk read through the market model, as in Wells, "The Kalman Filter in
  Finance" (1996).
- Bollerslev, "Generalized Autoregressive Conditional Heteroskedasticity" (1986): GARCH(1,1),
  fitted by maximum likelihood with variance targeting (Engle and Mezrich, 1996).
- Mandelbrot (1963) and Fama (1965) on fat tails: skew, excess kurtosis and the count of days
  beyond 3 standard deviations against what a normal curve expects.
"""

from __future__ import annotations

import math
from itertools import pairwise
from typing import Any

import numpy as np
import numpy.typing as npt
import pandas as pd

Arr = npt.NDArray[np.float64]

WINDOW = 756  # sessions, about 3 years
MIN_OBS = 500
YEAR = 252
STEP = 5  # sessions between the stored points of the beta path: about weekly


def _r(x: float, digits: int = 4) -> float:
    return round(float(x), digits)


def _window(r: pd.Series) -> pd.Series:
    return r.replace([np.inf, -np.inf], np.nan).dropna().iloc[-WINDOW:]


# --- GARCH(1,1) -------------------------------------------------------------------------------


def _garch_loglik(x: Arr, s2: float, alpha: Arr, beta: Arr) -> Arr:
    """Gaussian log-likelihood of GARCH(1,1) with variance targeting, for many (alpha, beta)
    pairs at once: h_t = s2 (1 − α − β) + α x²_{t−1} + β h_{t−1}, h_0 = s2."""
    omega = s2 * (1 - alpha - beta)
    h = np.full_like(alpha, s2)
    ll = np.zeros_like(alpha)
    prev = s2
    for xt in x:
        h = omega + alpha * prev + beta * h
        ll -= np.log(h) + xt * xt / h
        prev = xt * xt
    return 0.5 * ll


def _garch_fit(x: Arr) -> tuple[float, float, float]:
    """(alpha, beta, loglik) by a coarse grid over alpha and the persistence α + β, refined
    twice around the best point."""
    s2 = float(np.mean(x * x))
    a_lo, a_hi, p_lo, p_hi = 0.005, 0.30, 0.70, 0.998
    best = (0.05, 0.90, -math.inf)
    for _ in range(3):
        a_grid = np.linspace(a_lo, a_hi, 16)
        p_grid = np.linspace(p_lo, p_hi, 16)
        aa, pp = np.meshgrid(a_grid, p_grid)
        a, p = aa.ravel(), pp.ravel()
        ok = p - a > 0
        a, p = a[ok], p[ok]
        ll = _garch_loglik(x, s2, a, p - a)
        k = int(np.argmax(ll))
        if ll[k] > best[2]:
            best = (float(a[k]), float(p[k] - a[k]), float(ll[k]))
        da, dp = (a_hi - a_lo) / 15, (p_hi - p_lo) / 15
        ca, cp = best[0], best[0] + best[1]
        a_lo, a_hi = max(0.001, ca - 2 * da), min(0.5, ca + 2 * da)
        p_lo, p_hi = max(0.5, cp - 2 * dp), min(0.999, cp + 2 * dp)
    return best


def garch(r: pd.Series) -> dict[str, Any]:
    """Today's volatility as GARCH(1,1) reads it, the long-run level it returns to, and how fast
    (the half-life of a shock, in sessions). Yearly figures; returns demeaned."""
    w = _window(r)
    if len(w) < MIN_OBS:
        return {"status": "insufficient", "obs": int(len(w))}
    x = np.log1p(w.to_numpy(float))
    x = x - x.mean()
    s2 = float(np.mean(x * x))
    if s2 <= 0:
        return {"status": "insufficient", "obs": int(len(w))}
    alpha, beta, _ = _garch_fit(x)
    omega = s2 * (1 - alpha - beta)
    h = s2
    for xt in x:
        h = omega + alpha * xt * xt + beta * h  # after the loop: the variance for the next day
    persistence = alpha + beta
    half_life = math.log(0.5) / math.log(persistence)
    return {
        "status": "ok",
        "obs": int(len(x)),
        "sigma_now": _r(math.sqrt(h * YEAR)),
        "sigma_long": _r(math.sqrt(s2 * YEAR)),
        "alpha": _r(alpha),
        "beta": _r(beta),
        "persistence": _r(persistence),
        "half_life": _r(half_life, 1),
    }


# --- Kalman beta ------------------------------------------------------------------------------


def _kalman(y: Arr, m: Arr, alpha: float, b0: float, r_var: float, q: Arr) -> tuple[Arr, Arr, Arr]:
    """Filtered beta for every q at once. Returns (beta paths T×G, variances T×G, loglik G)."""
    t, g = len(y), len(q)
    b = np.full(g, b0)
    p = np.full(g, 1.0)
    betas = np.empty((t, g))
    var = np.empty((t, g))
    ll = np.zeros(g)
    for i in range(t):
        p = p + q  # predict: beta follows a random walk
        f = m[i] * m[i] * p + r_var  # variance of the forecast error
        e = y[i] - alpha - m[i] * b
        if i >= 20:  # let the start-up settle before it counts
            ll -= 0.5 * (np.log(f) + e * e / f)
        k = p * m[i] / f
        b = b + k * e
        p = p - k * m[i] * p
        betas[i], var[i] = b, p
    return betas, var, ll


def beta_path(r: pd.Series, rm: pd.Series) -> dict[str, Any]:
    """The stock's beta to the S&P 500 day by day: a Kalman filter on the market model
    r = α + β_t r^M + ε, with β_t a random walk. How fast β may move is fitted by maximum
    likelihood. Each point uses only the returns up to its date. Stored about weekly, with
    the 3-year regression beta for comparison."""
    joint = pd.concat([r, rm], axis=1, join="inner").replace([np.inf, -np.inf], np.nan).dropna()
    joint = joint.iloc[-WINDOW:]
    if len(joint) < MIN_OBS:
        return {"status": "insufficient", "obs": int(len(joint))}
    y = joint.iloc[:, 0].to_numpy(float)
    m = joint.iloc[:, 1].to_numpy(float)
    var_m = float(np.var(m, ddof=1))
    if var_m <= 0:
        return {"status": "insufficient", "obs": int(len(joint))}
    ols = float(np.cov(y, m, ddof=1)[0, 1] / var_m)
    alpha = float(y.mean() - ols * m.mean())
    resid = y - alpha - ols * m
    r_var = float(np.var(resid, ddof=1))
    # Starting beta: the first half year's regression, so the filter has no look-ahead.
    head = slice(0, 126)
    hv = float(np.var(m[head], ddof=1))
    b0 = float(np.cov(y[head], m[head], ddof=1)[0, 1] / hv) if hv > 0 else ols
    q = (r_var / var_m) * np.logspace(-6, -1, 21)
    betas, var, ll = _kalman(y, m, alpha, b0, r_var, q)
    k = int(np.argmax(ll))
    path, sd = betas[:, k], np.sqrt(var[:, k])
    dates = joint.index
    idx = list(range(len(path) - 1, 125, -STEP))[::-1]  # from half a year in, ending today
    last_year = path[-YEAR:]
    return {
        "status": "ok",
        "obs": int(len(joint)),
        "ols": _r(ols, 3),
        "now": _r(path[-1], 3),
        "now_sd": _r(sd[-1], 3),
        "low_1y": _r(last_year.min(), 3),
        "high_1y": _r(last_year.max(), 3),
        "points": [
            [pd.Timestamp(dates[i]).date().isoformat(), _r(path[i], 3), _r(sd[i], 3)] for i in idx
        ],
    }


# --- Distribution of daily moves --------------------------------------------------------------


def _phi(z: float) -> float:
    """The standard normal distribution function."""
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def _bin_width(sd: float) -> float:
    """The round width (0.1%, 0.2%, 0.25%, 0.5%, 1%, …) nearest a fifth of a typical day."""
    widths = [m * 10.0**e for e in range(-4, 0) for m in (1, 2, 2.5, 5)]
    return min(widths, key=lambda w: abs(math.log(w / (sd / 5))))


def moves(r: pd.Series) -> dict[str, Any]:
    """The last 3 years of daily returns as a histogram next to the normal curve with the same
    mean and standard deviation, its skew and excess kurtosis, and the days beyond 3 standard
    deviations against how many the normal curve expects. The bins have a round width and meet
    at 0, so each holds only up days or only down days."""
    w = _window(r)
    if len(w) < MIN_OBS:
        return {"status": "insufficient", "obs": int(len(w))}
    x = w.to_numpy(float)
    n = len(x)
    mean, sd = float(x.mean()), float(x.std(ddof=1))
    if sd <= 0:
        return {"status": "insufficient", "obs": n}
    z = (x - mean) / sd
    skew = float((z**3).mean())
    kurt = float((z**4).mean() - 3)
    # Bins out to 4 standard deviations on each side of 0; days beyond go into the end bins.
    width = _bin_width(sd)
    side = math.ceil(4 * sd / width - 1e-9)
    edges = np.array([round(k * width, 6) for k in range(-side, side + 1)])
    counts = np.histogram(np.clip(x, edges[0], edges[-1]), bins=edges)[0]
    below = [0.0, *(_phi((e - mean) / sd) for e in edges[1:-1]), 1.0]
    expected = [n * (b - a) for a, b in pairwise(below)]
    big = int((np.abs(z) > 3).sum())
    order = np.argsort(x)
    dates = w.index

    def day(i: int) -> list[Any]:
        return [pd.Timestamp(dates[i]).date().isoformat(), _r(x[i], 5)]

    return {
        "status": "ok",
        "obs": n,
        "mean": _r(mean, 6),
        "sd": _r(sd, 6),
        "skew": _r(skew, 3),
        "kurtosis": _r(kurt, 3),
        "edges": [_r(e, 5) for e in edges],
        "counts": [int(c) for c in counts],
        "normal": [_r(e, 2) for e in expected],
        "big_days": big,
        "big_expected": _r(n * 2 * _phi(-3), 1),
        "worst": [day(int(i)) for i in order[:3]],
        "best": [day(int(i)) for i in order[::-1][:3]],
    }
