"""Where the price sits, and market breadth (jobs/analytics/trend.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from jobs.analytics import trend as tm

DAYS = pd.bdate_range("2024-01-01", periods=400)


def test_a_steady_rise_is_an_uptrend_from_its_first_measurable_day() -> None:
    px = pd.Series(100 * 1.001 ** np.arange(400), index=DAYS)
    t = tm.price_trend(px)
    assert t["status"] == "ok" and t["phase"] == "up"
    # The phase is measurable from session 220 (200-day average + a month of slope).
    assert t["phase_sessions"] == 400 - 220 and t["phase_since"] == DAYS[220].date().isoformat()
    assert t["close"] > t["ma50"] > t["ma150"] > t["ma200"]
    assert t["below_high"] == 0.0 and t["above_low"] == pytest.approx(1.001**251 - 1)
    assert t["return_12m"] == pytest.approx(1.001**252 - 1)
    assert len(t["series"]) == 51 and t["series"][-1][0] == DAYS[-1].date().isoformat()


def test_a_fall_then_a_flat_spell() -> None:
    down = 100 * 0.999 ** np.arange(400)
    assert tm.price_trend(pd.Series(down, index=DAYS))["phase"] == "down"
    flat = np.concatenate([down[:390], np.full(10, down[389] * 1.2)])
    t = tm.price_trend(pd.Series(flat, index=DAYS))
    assert (
        t["phase"] == "sideways"
    )  # a jump above its averages: the 150-day is still under the 200-day
    assert t["phase_sessions"] == 10


def test_too_short() -> None:
    t = tm.price_trend(pd.Series(np.ones(100), index=DAYS[:100]))
    assert t == {"status": "insufficient", "obs": 100, "min_obs": tm.MIN_OBS}


def test_breadth_counts_each_session() -> None:
    days = pd.bdate_range("2023-01-02", periods=600)
    up = pd.Series(100 * 1.001 ** np.arange(600), index=days)
    down = pd.Series(100 * 0.999 ** np.arange(600), index=days)
    young = up.iloc[-100:]  # too young for a 200-day average or a 52-week high
    gone = up.iloc[:500]  # delisted: counted only while it traded
    b = tm.breadth({1: up, 2: down, 3: young, 4: gone}, days)
    assert len(b) == tm.BREADTH_SESSIONS
    last = b.iloc[-1]
    assert last["stocks"] == 3 and last["n200"] == 2 and last["above200"] == 1
    assert last["n50"] == 3 and last["above50"] == 2
    assert (last["new_highs"], last["new_lows"], last["n_hl"]) == (1, 1, 2)
    assert (last["advancers"], last["decliners"], last["unchanged"]) == (2, 1, 0)
    assert b.loc[days[450], "stocks"] == 3  # before young listed, while gone traded


def test_breadth_ignores_bad_data() -> None:
    days = pd.bdate_range("2023-01-02", periods=300)
    s = pd.Series(100.0, index=days)
    s.iloc[-1] = 300.0
    b = tm.breadth({1: s}, days)
    assert b.iloc[-1][["advancers", "decliners", "unchanged"]].tolist() == [0, 0, 0]
