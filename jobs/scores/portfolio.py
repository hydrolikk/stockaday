"""Stocks that would have balanced it (SPEC §6.7): for one stock, four partners from the largest
stocks that, held with it, give the highest Sharpe ratio a Markowitz optimizer finds.

Pure numpy, no I/O. Sources:
- Markowitz, "Portfolio Selection", Journal of Finance (1952): mean-variance portfolios.
- Sharpe, "Mutual Fund Performance", Journal of Business (1966): the ratio.
- Jorion, "Bayes-Stein Estimation for Portfolio Analysis", JFQA (1986): expected returns shrunk
  toward the return of the minimum-variance portfolio, so the optimizer does not simply chase
  the stocks that happened to do best.
- Ledoit and Wolf, "A well-conditioned estimator for large-dimensional covariance matrices",
  Journal of Multivariate Analysis (2004): covariance shrunk toward a scaled identity.

The weights are chosen with the shrunk estimates; the page then shows what that mix actually
did over the same three years (in sample), next to the stock alone.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt

from jobs.scores.models import RISK_FREE

Vec = npt.NDArray[np.float64]

WINDOW = 756  # sessions, about 3 years
MIN_OBS = 500  # the stock's own returns in the window
POOL_MIN_OBS = 700  # a candidate partner's returns in the window
POOL_SIZE = 300  # the largest stocks by market cap, one share class per company
PARTNERS = 4
STOCK_MIN = 0.20  # the page's stock keeps at least this weight
PARTNER_MAX = 0.40
PARTNER_MIN = 0.05  # in the final mix, so every partner shown matters
YEAR = 252


def ledoit_wolf(x: npt.NDArray[np.float64]) -> tuple[Vec, float]:
    """Covariance of the columns of x (T observations × N assets), shrunk toward mu·I with the
    Ledoit-Wolf (2004) intensity. Returns (matrix, intensity)."""
    t, n = x.shape
    xc = x - x.mean(axis=0)
    s = xc.T @ xc / t
    mu = float(np.trace(s)) / n
    target = mu * np.eye(n)
    delta = float(((s - target) ** 2).sum())
    norms = (xc**2).sum(axis=1)
    beta_bar = (float((norms**2).sum()) - t * float((s**2).sum())) / t**2
    beta = min(max(beta_bar, 0.0), delta)
    k = beta / delta if delta > 0 else 1.0
    return k * target + (1 - k) * s, k


def bayes_stein(mean: Vec, cov: Vec, t: int) -> tuple[Vec, float]:
    """Jorion (1986): each mean pulled toward the minimum-variance portfolio's mean, more so
    when the means are far apart relative to their noise. Returns (shrunk means, weight)."""
    n = len(mean)
    inv = np.linalg.inv(cov)
    ones = np.ones(n)
    w_min = inv @ ones / float(ones @ inv @ ones)
    mu0 = float(w_min @ mean)
    d = mean - mu0
    q = float(d @ inv @ d)
    phi = (n + 2) / ((n + 2) + t * q) if q > 0 else 1.0
    return (1 - phi) * mean + phi * mu0, phi


def project(v: Vec, lo: Vec, hi: Vec) -> Vec:
    """The point of {sum w = 1, lo <= w <= hi} closest to v. The sum of clip(v - tau, lo, hi)
    falls piecewise linearly in tau, with kinks at v - hi and v - lo: find the segment that
    crosses 1 and solve on it, exactly."""
    taus = np.sort(np.concatenate([v - hi, v - lo]))
    sums = np.clip(v[None, :] - taus[:, None], lo, hi).sum(axis=1)  # non-increasing
    k = int(np.searchsorted(-sums, -1.0, side="left"))  # first kink where the sum <= 1
    if k == 0:
        return np.clip(v - taus[0], lo, hi)
    if k >= len(taus):
        return np.clip(v - taus[-1], lo, hi)
    t0, t1, s0, s1 = taus[k - 1], taus[k], sums[k - 1], sums[k]
    tau = t1 if s0 == s1 else t0 + (s0 - 1.0) * (t1 - t0) / (s0 - s1)
    return np.clip(v - tau, lo, hi)


def _start(lo: Vec, hi: Vec) -> Vec:
    return project(lo + (1 - lo.sum()) / len(lo), lo, hi)


def max_sharpe(mean: Vec, cov: Vec, rf: float, lo: Vec, hi: Vec, iters: int = 600) -> Vec:
    """Long-only weights within [lo, hi], summing to 1, that maximise (w·mean − rf) / σ.
    Projected gradient ascent with backtracking; the ratio is quasi-concave on this set."""

    def sharpe(w: Vec) -> float:
        return (float(w @ mean) - rf) / math.sqrt(float(w @ cov @ w))

    w = _start(lo, hi)
    f = sharpe(w)
    step = 1.0
    change = 0.0
    for _ in range(iters):
        cw = cov @ w
        var = float(w @ cw)
        sd = math.sqrt(var)
        ex = float(w @ mean) - rf
        grad = (mean * sd - ex * cw / sd) / var
        moved = False
        while step > 1e-9:
            cand = project(w + step * grad, lo, hi)
            fc = sharpe(cand)
            if fc > f + 1e-12:
                change = float(np.abs(cand - w).sum())
                w, f, moved = cand, fc, True
                step *= 1.5
                break
            step /= 2
        if not moved or change < 1e-8:
            break
    return w


def min_variance(cov: Vec, lo: Vec, hi: Vec, iters: int = 600) -> Vec:
    """Long-only weights within [lo, hi], summing to 1, with the lowest variance."""
    w = _start(lo, hi)
    step = 1.0 / float(np.abs(cov).sum(axis=1).max())  # 1 / an upper bound on the curvature
    for _ in range(iters):
        nxt = project(w - step * 2 * (cov @ w), lo, hi)
        if float(np.abs(nxt - w).sum()) < 1e-10:
            return nxt
        w = nxt
    return w


def solve(mean: Vec, cov: Vec, rf: float, lo: Vec, hi: Vec) -> tuple[Vec, bool]:
    """The max-Sharpe weights, or the minimum-variance ones when no mix is expected to beat the
    risk-free rate (the ratio means nothing then). The flag says which."""
    w = max_sharpe(mean, cov, rf, lo, hi)
    if float(w @ mean) > rf:
        return w, True
    return min_variance(cov, lo, hi), False


def frontier(mean: Vec, cov: Vec, points: int = 25) -> list[list[float]]:
    """The efficient frontier of these assets with short sales allowed (Merton 1972, closed
    form), as [volatility, return] from the minimum-variance point to the best asset's return.
    Inputs and output are yearly."""
    inv = np.linalg.inv(cov)
    ones = np.ones(len(mean))
    a = float(ones @ inv @ ones)
    b = float(ones @ inv @ mean)
    c = float(mean @ inv @ mean)
    det = a * c - b * b
    r0 = b / a
    top = max(float(mean.max()), r0)
    out = []
    for i in range(points):
        r = r0 + (top - r0) * i / (points - 1)
        var = (a * r * r - 2 * b * r + c) / det if det > 0 else 1 / a
        out.append([_r(math.sqrt(max(var, 0.0))), _r(r)])
    return out


def _r(x: float, digits: int = 4) -> float:
    return round(float(x), digits)


@dataclass
class Pool:
    """The candidate partners: their ids, tickers, CIKs and daily returns (sessions × stocks,
    NaN where a stock has none)."""

    ids: list[int]
    tickers: list[str]
    ciks: list[int | None]
    returns: npt.NDArray[np.float64]


def stats(r: npt.NDArray[np.float64], w: Vec, rf: float) -> dict[str, float]:
    """What a mix rebalanced daily to w did: yearly return (arithmetic), volatility, Sharpe."""
    p = r @ w
    ret = float(p.mean()) * YEAR
    vol = float(p.std(ddof=1)) * math.sqrt(YEAR)
    return {"ret": _r(ret), "vol": _r(vol), "sharpe": _r((ret - rf) / vol if vol > 0 else 0, 3)}


def partners(
    sid: int,
    ticker: str,
    cik: int | None,
    r: npt.NDArray[np.float64],
    pool: Pool,
    rf: float = RISK_FREE,
) -> dict[str, Any]:
    """The four partners for one stock. r: the stock's daily returns on the pool's sessions
    (NaN where missing)."""
    have = ~np.isnan(r)
    obs = int(have.sum())
    if obs < MIN_OBS:
        return {"status": "insufficient", "obs": obs}
    keep = [
        i
        for i, (pid, pcik) in enumerate(zip(pool.ids, pool.ciks, strict=True))
        if pid != sid and (cik is None or pcik != cik)
    ]
    if len(keep) < PARTNERS:
        return {"status": "insufficient", "obs": obs}
    # The stock's sessions; a candidate's missing day counts as 0 (they have few).
    x = np.column_stack([r[have], np.nan_to_num(pool.returns[have][:, keep])])
    t = x.shape[0]
    cov, _ = ledoit_wolf(x)
    mean, _ = bayes_stein(x.mean(axis=0), cov, t)
    mean_y, cov_y = mean * YEAR, cov * YEAR

    # 1. Every candidate at once; 2. the four heaviest, again, each at least 5%.
    n = x.shape[1]
    lo = np.zeros(n)
    hi = np.full(n, PARTNER_MAX)
    lo[0], hi[0] = STOCK_MIN, 1.0
    w, _ = solve(mean_y, cov_y, rf, lo, hi)
    order = [int(i) for i in np.argsort(-w[1:], kind="stable")[:PARTNERS] + 1]
    pick = [0, *order]
    lo2 = np.full(len(pick), PARTNER_MIN)
    hi2 = np.full(len(pick), PARTNER_MAX)
    lo2[0], hi2[0] = STOCK_MIN, 1.0
    w2, rewarded = solve(mean_y[pick], cov_y[np.ix_(pick, pick)], rf, lo2, hi2)

    # What it did: raw history, the stock's sessions.
    xs = x[:, pick]
    raw_mean = xs.mean(axis=0) * YEAR
    raw_cov = np.cov(xs, rowvar=False) * YEAR
    vols = np.sqrt(np.diag(raw_cov))
    corr = raw_cov[0] / (vols[0] * vols)
    names = [ticker] + [pool.tickers[keep[i - 1]] for i in order]
    ids = [sid] + [pool.ids[keep[i - 1]] for i in order]
    rows = [
        {
            "security_id": ids[j],
            "ticker": names[j],
            "weight": _r(w2[j], 3),
            "ret": _r(raw_mean[j]),
            "vol": _r(vols[j]),
            "corr": _r(corr[j], 3),
        }
        for j in range(len(pick))
    ]
    alone = np.zeros(len(pick))
    alone[0] = 1.0
    return {
        "status": "ok" if rewarded else "min_variance",
        "obs": t,
        "pool": len(keep),
        "risk_free": rf,
        "rows": rows,
        "mix": stats(xs, w2, rf),
        "alone": stats(xs, alone, rf),
        "frontier": frontier(raw_mean, raw_cov),
    }


def build_pool(
    returns: dict[int, Any],
    sessions: list[Any],
    caps: dict[int, float | None],
    tickers: dict[int, str],
    ciks: dict[int, int | None],
) -> Pool:
    """The POOL_SIZE largest stocks with returns on at least POOL_MIN_OBS of the sessions, the
    largest share class of each company. returns: id -> pandas Series of daily returns."""
    import pandas as pd

    index = pd.DatetimeIndex(sessions)
    ids: list[int] = []
    cols: list[Vec] = []
    seen: set[int] = set()
    for sid in sorted((k for k in returns if caps.get(k)), key=lambda k: -(caps[k] or 0)):
        cik = ciks.get(sid)
        if cik is not None and cik in seen:
            continue
        col = returns[sid].reindex(index).to_numpy(float)
        if int((~np.isnan(col)).sum()) < POOL_MIN_OBS:
            continue
        ids.append(sid)
        cols.append(col)
        if cik is not None:
            seen.add(cik)
        if len(ids) == POOL_SIZE:
            break
    matrix = np.column_stack(cols) if cols else np.empty((len(index), 0))
    return Pool(ids, [tickers[i] for i in ids], [ciks.get(i) for i in ids], matrix)
