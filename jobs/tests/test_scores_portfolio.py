"""The Markowitz partners (SPEC §6.7): shrinkage, the constrained optimizer, the pool."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import pandas as pd

from jobs.scores import portfolio as pf

rng = np.random.default_rng(7)


def test_project_lands_in_the_box_and_sums_to_one() -> None:
    lo = np.array([0.2, 0, 0, 0, 0])
    hi = np.array([1, 0.4, 0.4, 0.4, 0.4])
    for _ in range(200):
        v = rng.normal(0, 2, 5)
        w = pf.project(v, lo, hi)
        assert abs(w.sum() - 1) < 1e-9
        assert np.all(w >= lo - 1e-12) and np.all(w <= hi + 1e-12)
        # Closest point: no random feasible point is nearer.
        for _ in range(20):
            u = pf.project(rng.normal(0, 1, 5), lo, hi)
            assert np.linalg.norm(v - w) <= np.linalg.norm(v - u) + 1e-9
    # A point already inside stays put.
    inside = np.array([0.3, 0.2, 0.2, 0.2, 0.1])
    assert np.allclose(pf.project(inside, lo, hi), inside)


def test_ledoit_wolf_shrinks_toward_a_scaled_identity() -> None:
    x = rng.normal(0, 1, (40, 30))  # few observations for the assets: heavy shrinkage
    cov, k = pf.ledoit_wolf(x)
    assert 0 < k <= 1
    sample = np.cov(x, rowvar=False, bias=True)
    assert np.allclose(np.trace(cov), np.trace(sample))
    assert np.linalg.eigvalsh(cov).min() > 0  # well conditioned where the sample one is not
    _, k_long = pf.ledoit_wolf(rng.normal(0, 1, (5000, 30)))
    assert k_long < k  # more data, less shrinkage


def test_bayes_stein_pulls_means_together() -> None:
    cov = np.diag([0.04, 0.04, 0.04])
    mean = np.array([0.30, 0.0, -0.10])
    shrunk, phi = pf.bayes_stein(mean, cov, t=50)
    assert 0 < phi < 1
    assert np.ptp(shrunk) < np.ptp(mean)
    assert np.allclose(shrunk.mean(), mean.mean())  # equal variances: the grand mean holds
    assert pf.bayes_stein(mean, cov, t=100000)[1] < phi  # a long history earns less pull


def test_max_sharpe_beats_every_random_mix() -> None:
    a = rng.normal(0, 1, (5, 5))
    cov = a @ a.T / 5 * 0.04 + np.eye(5) * 0.01
    mean = np.array([0.05, 0.12, 0.09, 0.15, 0.07])
    lo = np.array([0.2, 0.05, 0.05, 0.05, 0.05])
    hi = np.array([1, 0.4, 0.4, 0.4, 0.4])
    w, rewarded = pf.solve(mean, cov, 0.043, lo, hi)
    assert rewarded

    def sharpe(v: np.ndarray) -> float:
        return float((v @ mean - 0.043) / np.sqrt(v @ cov @ v))

    best = sharpe(w)
    for _ in range(3000):
        u = pf.project(rng.dirichlet(np.ones(5)), lo, hi)
        assert sharpe(u) <= best + 1e-6


def test_min_variance_when_nothing_beats_cash() -> None:
    cov = np.diag([0.04, 0.09, 0.01])
    mean = np.array([0.01, 0.02, 0.0])
    lo, hi = np.array([0.2, 0, 0]), np.array([1, 0.4, 0.4])
    w, rewarded = pf.solve(mean, cov, 0.043, lo, hi)
    assert not rewarded
    # Lowest variance: the calm third asset at its cap, the other 0.6 split inversely to the
    # variances of the first two (0.09 : 0.04).
    assert np.allclose(w, [0.6 * 0.09 / 0.13, 0.6 * 0.04 / 0.13, 0.4], atol=1e-4)


def test_frontier_starts_at_the_minimum_variance_point() -> None:
    cov = np.diag([0.04, 0.09])
    pts = pf.frontier(np.array([0.08, 0.12]), cov)
    vols = [p[0] for p in pts]
    assert min(vols) == vols[0]
    assert abs(vols[0] - np.sqrt(1 / (1 / 0.04 + 1 / 0.09))) < 1e-3
    assert pts[-1][1] == 0.12


def sessions(n: int) -> list[date]:
    days = [date(2024, 1, 1) + timedelta(days=i) for i in range(n * 2)]
    return [d for d in days if d.weekday() < 5][:n]


def test_pool_keeps_the_largest_one_class_per_company_with_enough_history() -> None:
    days = sessions(pf.WINDOW)
    idx = pd.DatetimeIndex(days)
    full = {i: pd.Series(rng.normal(0, 0.01, len(days)), index=idx) for i in range(1, 6)}
    full[6] = full[1][-100:]  # too short
    caps: dict[int, float | None] = {1: 50.0, 2: 40.0, 3: 30.0, 4: 20.0, 5: 60.0, 6: 99.0}
    ciks: dict[int, int | None] = {1: 1, 2: 2, 3: 1, 4: None, 5: 5, 6: 6}
    pool = pf.build_pool(full, days, caps, {i: f"T{i}" for i in caps}, ciks)
    assert pool.ids == [5, 1, 2, 4]  # 3 shares 1's company; 6 has 100 days
    assert pool.returns.shape == (pf.WINDOW, 4)


def test_partners_respect_the_limits_and_skip_the_stock_itself() -> None:
    days = sessions(pf.WINDOW)
    market = rng.normal(0.0004, 0.01, len(days))
    n = 30
    returns = market[:, None] * rng.uniform(0.5, 1.5, n) + rng.normal(0, 0.015, (len(days), n))
    pool = pf.Pool(list(range(1, n + 1)), [f"T{i}" for i in range(1, n + 1)],
                   list(range(1, n + 1)), returns)  # fmt: skip
    out = pf.partners(3, "T3", 3, returns[:, 2], pool)
    assert out["status"] in ("ok", "min_variance") and out["pool"] == n - 1
    rows = out["rows"]
    assert rows[0]["ticker"] == "T3" and rows[0]["corr"] == 1.0
    assert "T3" not in [r["ticker"] for r in rows[1:]]
    assert abs(sum(r["weight"] for r in rows) - 1) < 0.005
    assert rows[0]["weight"] >= 0.2 - 1e-3
    assert all(0.05 - 1e-3 <= r["weight"] <= 0.4 + 1e-3 for r in rows[1:])
    # Mixing with partners lowers the volatility here.
    assert out["mix"]["vol"] < out["alone"]["vol"]
    # Too little history.
    short = returns[:, 2].copy()
    short[: pf.WINDOW - 400] = np.nan
    assert pf.partners(3, "T3", 3, short, pool) == {"status": "insufficient", "obs": 400}
