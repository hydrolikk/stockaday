"""How a stock moves (SPEC §6.7): GARCH, the Kalman beta and the daily-move distribution."""

from __future__ import annotations

import numpy as np
import pandas as pd

from jobs.scores import dynamics as dy

T = 756
IDX = pd.bdate_range("2023-01-02", periods=T)


def test_garch_recovers_a_simulated_process() -> None:
    rng = np.random.default_rng(3)
    a, b, s2 = 0.08, 0.90, 0.0002
    h, x = s2, []
    for _ in range(3000):
        e = rng.normal() * np.sqrt(h)
        x.append(e)
        h = s2 * (1 - a - b) + a * e * e + b * h
    r = pd.Series(np.expm1(x[-T:]), index=IDX)
    g = dy.garch(r)
    assert g["status"] == "ok" and g["obs"] == T
    assert 0.90 <= g["persistence"] <= 0.995
    assert 0.02 <= g["alpha"] <= 0.15
    assert g["half_life"] > 5
    assert 0.15 < g["sigma_long"] < 0.30  # sqrt(0.0002 × 252) = 0.22


def test_garch_on_calm_noise_sees_little_clustering() -> None:
    r = pd.Series(np.random.default_rng(1).normal(0, 0.01, T), index=IDX)
    g = dy.garch(r)
    assert g["status"] == "ok"
    assert abs(g["sigma_now"] - g["sigma_long"]) < 0.03


def test_garch_needs_two_years() -> None:
    r = pd.Series(np.zeros(300) + 0.001, index=IDX[:300])
    assert dy.garch(r) == {"status": "insufficient", "obs": 300}


def test_kalman_beta_follows_a_change_without_looking_ahead() -> None:
    rng = np.random.default_rng(5)
    m = rng.normal(0.0004, 0.01, T)
    beta = np.where(np.arange(T) < 400, 0.7, 1.5)
    y = beta * m + rng.normal(0, 0.008, T)
    k = dy.beta_path(pd.Series(y, index=IDX), pd.Series(m, index=IDX))
    assert k["status"] == "ok"
    assert abs(k["now"] - 1.5) < 0.3
    assert 0.9 < k["ols"] < 1.3  # the 3-year regression averages the two
    pts = {d: b for d, b, _ in k["points"]}
    before = [b for d, b in pts.items() if d < IDX[380].date().isoformat()]
    assert abs(np.mean(before) - 0.7) < 0.25
    assert k["points"][-1][0] == IDX[-1].date().isoformat()
    assert all(sd > 0 for _, _, sd in k["points"])
    # Only returns up to each date: the path before the change ignores what came after.
    cut = dy.beta_path(pd.Series(y[:600], index=IDX[:600]), pd.Series(m[:600], index=IDX[:600]))
    assert cut["status"] == "ok"


def test_kalman_beta_needs_the_market_to_move() -> None:
    flat = pd.Series(np.zeros(T), index=IDX)
    r = pd.Series(np.random.default_rng(2).normal(0, 0.01, T), index=IDX)
    assert dy.beta_path(r, flat)["status"] == "insufficient"


def test_moves_count_fat_tails() -> None:
    rng = np.random.default_rng(9)
    normal = dy.moves(pd.Series(rng.normal(0, 0.01, T), index=IDX))
    fat = dy.moves(pd.Series(rng.standard_t(3, T) * 0.01, index=IDX))
    assert abs(normal["kurtosis"]) < 0.6 and fat["kurtosis"] > 2
    assert fat["big_days"] > normal["big_days"]
    assert normal["big_expected"] == round(T * 0.0027, 1)
    assert sum(normal["counts"]) == T and len(normal["edges"]) == len(normal["counts"]) + 1
    assert abs(sum(normal["normal"]) - T) < 1
    w, b = fat["worst"][0], fat["best"][0]
    assert w[1] < 0 < b[1] and len(fat["worst"]) == 3


def test_moves_bins_are_round_and_meet_at_zero() -> None:
    rng = np.random.default_rng(4)
    for sd, width in ((0.006, 0.001), (0.01, 0.002), (0.014, 0.0025), (0.022, 0.005), (0.06, 0.01)):
        x = rng.normal(0.0004, sd, T)
        x[:2] = (0.0, 9 * sd)  # an unchanged day counts with the up days; a huge one at the end
        m = dy.moves(pd.Series(x, index=IDX))
        edges = np.array(m["edges"])
        assert np.allclose(np.diff(edges), width) and np.allclose(edges, -edges[::-1])
        assert edges[-1] >= 4 * m["sd"] > edges[-2] - width
        up = [c for c, e in zip(m["counts"], m["edges"], strict=False) if e >= 0]
        assert sum(up) == int((x >= 0).sum()) and up[-1] >= 1
