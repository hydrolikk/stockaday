"""Metric 7: the stocks that move most alike and most against each stock (SPEC §6.3).

Pearson correlation of daily returns over the last 252 S&P 500 sessions, pairwise over the
sessions where both stocks have a return (at least 200), computed for every pair at once
with matrix products. Two versions:

- raw: the returns as they are. Most stocks move with the market, so these are mostly
  positive.
- adjusted: the residuals e = r − α − β·r^M of each stock's market-model fit over the same
  window: what is left once the S&P 500's move is taken out.

Share classes of one company (same CIK) are not compared with each other, and stocks that
barely trade are never listed as someone's peers. Pure functions.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import dataclass

import numpy as np
import pandas as pd

WINDOW = 252
MIN_OBS = 200
TOP_N = 10


@dataclass(frozen=True)
class Peer:
    sid: int
    rho: float
    obs: int


def pairwise_corr(x: np.ndarray, min_obs: int = MIN_OBS) -> tuple[np.ndarray, np.ndarray]:
    """Correlations between the columns of x (sessions × stocks, NaN where missing), each pair
    over the rows where both have a value. Returns (rho, n); rho is NaN where n < min_obs or
    a column has no variance over those rows."""
    mask = ~np.isnan(x)
    m = mask.astype(float)
    x0 = np.where(mask, x, 0.0)
    n = m.T @ m
    sx = x0.T @ m  # [i, j]: sum of x_i over the rows where j is present too
    sxx = (x0 * x0).T @ m
    sxy = x0.T @ x0
    with np.errstate(divide="ignore", invalid="ignore"):
        cov = sxy - sx * sx.T / n
        var_i = sxx - sx * sx / n
        rho = cov / np.sqrt(var_i * var_i.T)
    # No variance: zero up to rounding, relative to the sum of squares.
    flat = ~(var_i > 1e-9 * sxx)
    rho[(n < min_obs) | flat | flat.T] = np.nan
    return np.clip(rho, -1.0, 1.0), n.astype(int)


def market_residuals(r: pd.DataFrame, rm: pd.Series, min_obs: int = MIN_OBS) -> pd.DataFrame:
    """Each column minus its least-squares fit α + β·r^M, over the rows where both exist."""
    out = pd.DataFrame(np.nan, index=r.index, columns=r.columns)
    market = rm.reindex(r.index).to_numpy(float)
    for col in r.columns:
        y = r[col].to_numpy(float)
        ok = ~np.isnan(y) & ~np.isnan(market)
        if ok.sum() < min_obs:
            continue
        xm, ym = market[ok], y[ok]
        var = xm.var()
        if var <= 0:
            continue
        beta = ((xm - xm.mean()) * (ym - ym.mean())).mean() / var
        alpha = ym.mean() - beta * xm.mean()
        res = np.full(len(y), np.nan)
        res[ok] = ym - alpha - beta * xm
        out[col] = res
    return out


def peers(
    r: pd.DataFrame,
    company: Mapping[int, object],
    top_n: int = TOP_N,
    min_obs: int = MIN_OBS,
    candidates: Collection[int] | None = None,
) -> dict[int, tuple[list[Peer], list[Peer]]]:
    """For each column (a security id): the top_n most and the top_n least correlated other
    columns, most extreme first, never the same column in both. `company` maps an id to its
    company (CIK); ids of one company are skipped. With `candidates`, only those ids are
    listed. Columns with fewer than min_obs values get no entry."""
    ids = [int(c) for c in r.columns]
    rho, n = pairwise_corr(r.to_numpy(float), min_obs)
    np.fill_diagonal(rho, np.nan)
    # A company number per column; columns with no company get one of their own.
    codes = {
        k: i for i, k in enumerate(dict.fromkeys(company.get(i) for i in ids)) if k is not None
    }
    key = np.array([codes.get(company.get(i), -1 - j) for j, i in enumerate(ids)])
    rho[key[:, None] == key[None, :]] = np.nan
    if candidates is not None:
        allowed = set(candidates)
        rho[:, [i not in allowed for i in ids]] = np.nan
    out: dict[int, tuple[list[Peer], list[Peer]]] = {}
    for a, sid in enumerate(ids):
        row = rho[a]
        valid = np.flatnonzero(~np.isnan(row))
        if valid.size == 0:
            continue
        order = valid[np.argsort(row[valid], kind="stable")]
        # A stock is never in both lists: with fewer than 2·top_n others, they share them out.
        n_lo = min(top_n, order.size // 2)
        n_hi = min(top_n, order.size - n_lo)
        hi = [Peer(ids[b], float(row[b]), int(n[a, b])) for b in order[::-1][:n_hi]]
        lo = [Peer(ids[b], float(row[b]), int(n[a, b])) for b in order[:n_lo]]
        out[sid] = (hi, lo)
    return out


def window(returns: Mapping[int, pd.Series], calendar: pd.DatetimeIndex) -> pd.DataFrame:
    """The last WINDOW sessions' returns of the given stocks, one column each; stocks with
    fewer than MIN_OBS returns there are left out."""
    sessions = calendar[-WINDOW:]
    cols = {sid: r.reindex(sessions) for sid, r in returns.items()}
    frame = pd.DataFrame(cols, index=sessions)
    return frame.loc[:, frame.notna().sum() >= MIN_OBS]
