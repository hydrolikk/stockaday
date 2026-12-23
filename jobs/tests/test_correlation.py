"""Metric 7: correlations between stocks (SPEC §6.3)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from jobs.analytics import correlation as c

RNG = np.random.default_rng(7)
DAYS = pd.bdate_range("2026-01-01", periods=252)


def test_pairwise_matches_pandas_with_gaps() -> None:
    x = RNG.normal(size=(252, 4))
    x[:, 1] += 0.8 * x[:, 0]
    x[5:30, 2] = np.nan
    x[100:110, 0] = np.nan
    rho, n = c.pairwise_corr(x, min_obs=200)
    expected = pd.DataFrame(x).corr(min_periods=200).to_numpy()
    np.testing.assert_allclose(rho, expected, atol=1e-10)
    assert n[0, 2] == 252 - 25 - 10 and n[1, 1] == 252


def test_too_few_sessions_or_no_variance() -> None:
    x = RNG.normal(size=(252, 3))
    x[:60, 1] = np.nan  # 192 left
    x[:, 2] = 0.01
    rho, _ = c.pairwise_corr(x, min_obs=200)
    assert np.isnan(rho[0, 1]) and np.isnan(rho[0, 2]) and rho[0, 0] == pytest.approx(1)


def test_residuals_remove_the_market() -> None:
    rm = pd.Series(RNG.normal(0, 0.01, 252), index=DAYS)
    own = RNG.normal(0, 0.01, 252)
    r = pd.DataFrame({1: 0.001 + 1.5 * rm.to_numpy() + own}, index=DAYS)
    e = c.market_residuals(r, rm)
    assert abs(np.corrcoef(e[1], rm)[0, 1]) < 1e-10
    assert np.corrcoef(e[1], own)[0, 1] > 0.99


def test_peers_order_and_share_classes() -> None:
    m = RNG.normal(0, 0.01, 252)
    noise = lambda s: RNG.normal(0, s, 252)  # noqa: E731
    r = pd.DataFrame(
        {
            1: m + noise(0.002),
            2: m + noise(0.002),  # same company as 1: skipped
            3: m + noise(0.004),
            4: m + noise(0.02),
            5: -m + noise(0.004),
        },
        index=DAYS,
    )
    got = c.peers(r, {1: 100, 2: 100}, top_n=2)
    most, least = got[1]
    assert [p.sid for p in most] == [3, 4] and [p.sid for p in least] == [5]
    assert most[0].rho > 0.9 and least[0].rho < -0.9 and most[0].obs == 252
    assert [p.sid for p in got[3][0]] == [1, 2]  # 3 is a different company


def test_few_stocks_are_shared_out_between_the_lists() -> None:
    m = RNG.normal(0, 0.01, 252)
    r = pd.DataFrame({i: m * (1 - i / 5) + RNG.normal(0, 0.003, 252) for i in range(6)}, index=DAYS)
    most, least = c.peers(r, {}, top_n=10)[0]
    assert len(most) == 3 and len(least) == 2
    assert not {p.sid for p in most} & {p.sid for p in least}


def test_window_keeps_stocks_with_enough_returns() -> None:
    cal = pd.bdate_range("2025-06-01", periods=400)
    full = pd.Series(0.01, index=cal)
    short = full.iloc[-150:]
    w = c.window({1: full, 2: short}, cal)
    assert list(w.columns) == [1] and len(w) == c.WINDOW and w.index[-1] == cal[-1]


def test_only_candidates_are_listed() -> None:
    m = RNG.normal(0, 0.01, 252)
    r = pd.DataFrame({i: m + RNG.normal(0, 0.004, 252) for i in range(5)}, index=DAYS)
    got = c.peers(r, {}, top_n=10, candidates={1, 2, 3})
    assert set(got) == {0, 1, 2, 3, 4}  # every stock gets its own lists
    listed = {p.sid for hi, lo in got.values() for p in hi + lo}
    assert listed == {1, 2, 3}
