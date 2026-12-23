"""The analytics formulas of SPEC §6 and §6.3, as pure functions over pandas Series.

Conventions:
- A *calendar* series is indexed by the S&P 500 session dates (benchmark_prices), from the
  stock's first price to the latest session, with NaN where the stock has no price. A return
  on session t then exists only if the stock has prices on both t-1 and t.
- Dates are pandas Timestamps (midnight, no time zone).
- Standard deviations are sample statistics (ddof = 1).
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

Series = pd.Series  # of float, indexed by Timestamp


# --- §6 notation ----------------------------------------------------------------------------


def total_return_index(close: Series, dividends: Series) -> Series:
    """TR_0 = 1, TR_t = TR_{t-1} (P_t + D_t) / P_{t-1}, on the stock's own price dates.

    A dividend whose ex-date has no price row counts on the next priced session. Dividends on
    or before the first price date, or after the last, don't affect the index.
    """
    if close.empty:
        return close.astype(float)
    d = np.zeros(len(close))
    if not dividends.empty:
        pos = close.index.searchsorted(dividends.index, side="left")
        for p, amount in zip(pos, dividends.to_numpy(dtype=float), strict=True):
            if 0 < p < len(close):
                d[int(p)] += amount
    ratio = (close + pd.Series(d, index=close.index)) / close.shift(1)
    ratio.iloc[0] = 1.0
    return ratio.cumprod()


def on_calendar(series: Series, calendar: pd.DatetimeIndex) -> Series:
    """The series on every session from its first date to the end of the calendar."""
    if series.empty:
        return series
    sessions = calendar[calendar >= series.index[0]]
    return series.reindex(sessions)


def simple_returns(tr: Series) -> Series:
    """r_t = TR_t / TR_{t-1} - 1 (NaN when either side is missing)."""
    return tr / tr.shift(1) - 1.0


def log_returns(r: Series) -> Series:
    """l_t = ln(1 + r_t)."""
    return pd.Series(np.log1p(r.to_numpy(dtype=float)), index=r.index)


# --- Metric 1: earnings reaction ------------------------------------------------------------


@dataclass
class EarningsEvent:
    session: pd.Timestamp
    r: float  # stock reaction R
    rm: float  # S&P 500 move on the same session

    @property
    def ar(self) -> float:
        return self.r - self.rm


def earnings_reaction(
    r: Series,
    rm: Series,
    event_sessions: Iterable[pd.Timestamp],
    latest: pd.Timestamp,
    max_events: int = 12,
    min_events: int = 4,
    normal_years: int = 3,
) -> dict[str, Any]:
    """Reaction R = TR_s/TR_{s-1} - 1 on item-2.02 sessions s, against the market move.

    `r` and `rm` are calendar series. Uses the last `max_events` events that have both
    returns; fewer than `min_events` is "insufficient". The earnings-day multiple compares
    mean |R| with mean |r_t| on the other sessions of the last `normal_years` years.
    """
    sessions = sorted(set(event_sessions))
    events = [
        EarningsEvent(s, float(r[s]), float(rm[s]))
        for s in sessions
        if s in r.index and s in rm.index and _finite(r[s]) and _finite(rm[s])
    ][-max_events:]
    out: dict[str, Any] = {"n": len(events), "events": events}
    if len(events) < min_events:
        out["status"] = "insufficient"
        return out
    rs = np.array([e.r for e in events])
    ars = np.array([e.ar for e in events])
    start = latest - pd.DateOffset(years=normal_years)
    all_events = set(sessions)
    normal = r[(r.index > start) & (r.index <= latest) & ~r.index.isin(list(all_events))]
    normal = normal.dropna()
    normal_abs = float(normal.abs().mean()) if len(normal) else math.nan
    out.update(
        status="ok",
        mean_r=float(rs.mean()),
        mean_abs_r=float(np.abs(rs).mean()),
        mean_ar=float(ars.mean()),
        mean_abs_ar=float(np.abs(ars).mean()),
        share_up=float((rs > 0).mean()),
        normal_mean_abs_r=normal_abs,
        multiple=float(np.abs(rs).mean() / normal_abs) if normal_abs > 0 else math.nan,
    )
    return out


# --- Metric 2: volatility and beta ----------------------------------------------------------


def annual_volatility(ell: Series, window: int = 252, min_obs: int = 200) -> tuple[float, int]:
    """sigma_ann = stdev(l_t over the last `window` sessions) * sqrt(252); NaN if too few."""
    obs = ell.iloc[-window:].dropna()
    if len(obs) < min_obs:
        return math.nan, len(obs)
    return float(obs.std(ddof=1)) * math.sqrt(252), len(obs)


@dataclass
class Beta:
    beta: float
    rho: float
    r2: float
    obs: int


def beta(r: Series, rm: Series, n: int = 252, min_obs: int = 200) -> Beta:
    """beta = cov(r, r^M) / var(r^M) over the last n sessions where both have returns."""
    joint = pd.concat([r, rm], axis=1, join="inner").dropna().iloc[-n:]
    if len(joint) < min_obs:
        return Beta(math.nan, math.nan, math.nan, len(joint))
    x = joint.iloc[:, 0].to_numpy(dtype=float)
    m = joint.iloc[:, 1].to_numpy(dtype=float)
    cov = np.cov(x, m, ddof=1)
    var_m = cov[1, 1]
    if var_m <= 0 or cov[0, 0] <= 0:
        return Beta(math.nan, math.nan, math.nan, len(joint))
    rho = cov[0, 1] / math.sqrt(cov[0, 0] * var_m)
    return Beta(float(cov[0, 1] / var_m), float(rho), float(rho * rho), len(joint))


# --- Metric 3: year to date vs sector -------------------------------------------------------


def year_start(calendar: pd.DatetimeIndex, latest: pd.Timestamp) -> pd.Timestamp | None:
    """Y0: the last session of the calendar year before the latest session's year."""
    before = calendar[calendar.year < latest.year]
    return before[-1] if len(before) else None


def value_at(series: Series, when: pd.Timestamp) -> float:
    """The last non-missing value on or before `when` (NaN if none)."""
    s = series.loc[:when].dropna()
    return float(s.iloc[-1]) if len(s) else math.nan


def ytd_return(tr: Series, y0: pd.Timestamp | None) -> tuple[str, float]:
    """Stock YTD = TR_latest / TR_Y0 - 1, on the stock's own price dates."""
    if y0 is None or tr.dropna().empty:
        return "no_data", math.nan
    if tr.dropna().index[0] > y0:
        return "listed_after", math.nan
    return "ok", float(tr.dropna().iloc[-1] / value_at(tr, y0) - 1.0)


@dataclass
class SectorIndex:
    level: Series  # I_t, starting at 100
    n: Series  # constituents per session
    exclusions: list[tuple[Any, pd.Timestamp, float]] = field(default_factory=list)


LIQUID_DOLLARS = 1_000_000.0  # median value traded per session
LIQUID_WINDOW = 63
LIQUID_MIN_OBS = 10


def liquid(close: Series, volume: Series) -> Series:
    """True on the sessions where the stock's median dollar volume over its LIQUID_WINDOW
    previous sessions was at least LIQUID_DOLLARS: known before the session, and unchanged by
    splits (prices and volumes are both split-adjusted).

    Very small stocks trade by the penny: their prices bounce between bid and ask, and an
    equal-weighted, daily rebalanced index of them drifts up on the bounces alone. They also
    fill lists of "least alike" stocks with noise.
    """
    traded = (close * volume).rolling(LIQUID_WINDOW, min_periods=LIQUID_MIN_OBS).median()
    return traded.shift(1) >= LIQUID_DOLLARS


def sector_index(
    returns: dict[Any, Series],
    calendar: pd.DatetimeIndex,
    splits: set[tuple[Any, pd.Timestamp]],
    max_move: float = 0.5,
) -> SectorIndex:
    """Equal weights, rebalanced daily: I_t = I_{t-1} (1 + mean_i r_{i,t}), I_first = 100.

    Constituents on t are the stocks with a return on t (prices on t-1 and t), including ones
    delisted later; the caller leaves out the returns of illiquid sessions (liquid).
    |r| > max_move without a split that day is dropped as bad data and logged.
    """
    if not returns:
        empty = pd.Series(dtype=float, index=calendar[:0])
        return SectorIndex(empty, empty.astype(int))
    df = pd.DataFrame({k: v for k, v in returns.items()}).reindex(calendar)
    exclusions: list[tuple[Any, pd.Timestamp, float]] = []
    big = df.abs() > max_move
    if big.to_numpy().any():
        for t, key in zip(*np.nonzero(big.to_numpy()), strict=True):
            sid, day = df.columns[key], df.index[t]
            if (sid, day) not in splits:
                exclusions.append((sid, day, float(df.to_numpy()[t, key])))
                df.iat[t, key] = np.nan
    n = df.count(axis=1)
    if not (n > 0).any():
        empty = pd.Series(dtype=float, index=calendar[:0])
        return SectorIndex(empty, empty.astype(int), exclusions)
    # The base session is the one before the first return; the index is 100 there.
    first_return = int(np.argmax((n > 0).to_numpy()))
    base = max(first_return - 1, 0)
    growth = (1.0 + df.mean(axis=1).where(n > 0, 0.0)).iloc[base:]
    growth.iloc[0] = 1.0
    level = 100.0 * growth.cumprod()
    return SectorIndex(level, n.iloc[base:].astype(int), exclusions)


def percentile_rank(value: float, peers: Iterable[float]) -> tuple[float, int]:
    """Share (0-100) of the other stocks with a lower YTD return; ties count half."""
    others = [p for p in peers if _finite(p)]
    if not others:
        return math.nan, 0
    below = sum(p < value for p in others)
    equal = sum(p == value for p in others)
    return 100.0 * (below + 0.5 * equal) / len(others), len(others)


# --- Metric 4: drawdown ---------------------------------------------------------------------


def drawdown(tr: Series, years: int = 5) -> dict[str, Any]:
    """DD_t = TR_t / max_{u<=t} TR_u - 1 over the last `years` years of the stock's prices."""
    tr = tr.dropna()
    if tr.empty:
        return {"status": "no_data"}
    start = tr.index[-1] - pd.DateOffset(years=years)
    tr = tr[tr.index >= start]
    dd = tr / tr.cummax() - 1.0
    trough = pd.Timestamp(dd.index[int(np.argmin(dd.to_numpy(float)))])
    out: dict[str, Any] = {
        "status": "ok",
        "from": tr.index[0],
        "current": float(dd.iloc[-1]),
        "max_dd": float(dd.min()),
        "peak": None,
        "trough": None,
        "recovery": None,
        "dd": dd,
    }
    if dd.min() < 0:
        before = tr[tr.index <= trough]
        peak = pd.Timestamp(before.index[int(np.argmax(before.to_numpy(float)))])
        after = tr[tr.index >= trough]
        back = after[after >= float(before.max())]
        out.update(peak=peak, trough=trough, recovery=back.index[0] if len(back) else None)
    return out


def weekly_last(series: Series) -> Series:
    """The last value of each ISO week, dated on that week's last session."""
    if series.empty:
        return series
    iso = pd.DatetimeIndex(series.index).isocalendar()
    key = iso["year"].astype(int) * 100 + iso["week"].astype(int)
    last_dates = series.index.to_series().groupby(key.to_numpy()).max()
    return series.loc[last_dates.to_numpy()]


# --- Metric 5: volume spikes ----------------------------------------------------------------


def volume_z(volume: Series, lookback: int = 60, min_prior: int = 40) -> Series:
    """z_t = (ln V_t - mean(ln V_{t-60..t-1})) / stdev(ln V_{t-60..t-1}), on the calendar."""
    v = volume.astype(float)
    lv = pd.Series(np.log(v.where(v > 0).to_numpy(dtype=float)), index=v.index)
    prior = lv.shift(1).rolling(lookback, min_periods=min_prior)
    sd = prior.std(ddof=1)
    return (lv - prior.mean()) / sd.where(sd > 0)


def volume_spikes(
    volume: Series,
    event_sessions: set[pd.Timestamp],
    window: int = 252,
    threshold: float = 3.0,
    lookback: int = 60,
    min_prior: int = 40,
) -> dict[str, Any]:
    """Spikes (z >= 3) in the last `window` sessions, explained by an event on t or t-1."""
    z = volume_z(volume, lookback, min_prior)
    recent = z.iloc[-window:]
    scored = int(recent.notna().sum())
    if scored == 0:
        return {"status": "insufficient", "sessions": 0, "spikes": []}
    prev = pd.Series(z.index.to_series().shift(1).to_numpy(), index=z.index)
    spikes = []
    for i in np.flatnonzero((recent >= threshold).to_numpy()):
        t = pd.Timestamp(recent.index[int(i)])
        p = prev.loc[t]
        explained = t in event_sessions or (not pd.isna(p) and p in event_sessions)
        spikes.append((t, float(recent.iloc[i]), float(volume.loc[t]), explained))
    n = len(spikes)
    return {
        "status": "ok",
        "sessions": scored,
        "spikes": spikes,
        "explained": sum(s[3] for s in spikes),
        "share_explained": (sum(s[3] for s in spikes) / n) if n else math.nan,
    }


def _finite(x: Any) -> bool:
    try:
        return math.isfinite(float(x))
    except (TypeError, ValueError):
        return False
