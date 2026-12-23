"""Every analytics formula (SPEC §6, §6.3) against small hand-computed cases (tolerance 1e-9).

Expected values are written out as the arithmetic a person would do, not recomputed with the
code under test.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from jobs.analytics import metrics as m

TOL = 1e-9


def days(*isos: str) -> pd.DatetimeIndex:
    return pd.DatetimeIndex([pd.Timestamp(x) for x in isos])


def s(values: list[float], index: pd.DatetimeIndex) -> pd.Series:
    return pd.Series(values, index=index, dtype=float)


CAL = days("2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09")


# --- §6 notation ----------------------------------------------------------------------------


def test_total_return_index_with_a_dividend() -> None:
    close = s([10, 11, 10.5, 12], CAL[:4])
    div = s([0.5], CAL[2:3])
    tr = m.total_return_index(close, div)
    # TR = 1, 11/10, 1.1 * (10.5 + 0.5) / 11, then * 12 / 10.5
    assert tr.tolist() == pytest.approx([1, 1.1, 1.1, 1.1 * 12 / 10.5], abs=TOL)


def test_dividend_without_a_price_row_counts_on_the_next_session() -> None:
    close = s([10, 10, 10], days("2026-01-05", "2026-01-07", "2026-01-08"))
    div = s([1.0, 9.0, 9.0], days("2026-01-06", "2026-01-02", "2026-01-09"))
    tr = m.total_return_index(close, div)
    # 6 Jan has no bar: its dividend counts on 7 Jan. Before the first / after the last: none.
    assert tr.tolist() == pytest.approx([1, 1.1, 1.1], abs=TOL)


def test_returns_on_the_calendar_skip_gaps() -> None:
    tr = s([1, 1.1, 1.21, 1.331], days("2026-01-05", "2026-01-06", "2026-01-08", "2026-01-09"))
    cal = m.on_calendar(tr, CAL)
    assert list(cal.index) == list(CAL)
    r = m.simple_returns(cal)
    # 7 Jan has no price: no return on 7 Jan or 8 Jan.
    assert math.isnan(r.iloc[0]) and math.isnan(r.iloc[2]) and math.isnan(r.iloc[3])
    assert r.iloc[1] == pytest.approx(0.1, abs=TOL)
    assert r.iloc[4] == pytest.approx(1.331 / 1.21 - 1, abs=TOL)
    ell = m.log_returns(r)
    assert ell.iloc[1] == pytest.approx(math.log(1.1), abs=TOL)


# --- Metric 1 -------------------------------------------------------------------------------


def test_earnings_reaction() -> None:
    idx = pd.bdate_range("2026-01-05", periods=10)
    r = s([np.nan, 0.01, -0.02, 0.04, 0.0, 0.01, -0.03, 0.02, 0.005, -0.01], idx)
    rm = s([np.nan, 0.0, 0.01, 0.01, 0.0, 0.0, -0.01, 0.0, 0.0, 0.0], idx)
    events = [idx[2], idx[3], idx[6], idx[7], idx[0]]  # idx[0] has no return: skipped
    out = m.earnings_reaction(r, rm, events, latest=idx[-1], min_events=4)
    assert out["status"] == "ok" and out["n"] == 4
    # R = -0.02, 0.04, -0.03, 0.02; R^M = 0.01, 0.01, -0.01, 0.00
    assert out["mean_r"] == pytest.approx((-0.02 + 0.04 - 0.03 + 0.02) / 4, abs=TOL)
    assert out["mean_abs_r"] == pytest.approx((0.02 + 0.04 + 0.03 + 0.02) / 4, abs=TOL)
    # AR = -0.03, 0.03, -0.02, 0.02
    assert out["mean_ar"] == pytest.approx(0.0, abs=TOL)
    assert out["mean_abs_ar"] == pytest.approx((0.03 + 0.03 + 0.02 + 0.02) / 4, abs=TOL)
    assert out["share_up"] == pytest.approx(0.5, abs=TOL)
    # Normal sessions: idx 1, 4, 5, 8, 9 -> |r| = 0.01, 0, 0.01, 0.005, 0.01
    normal = (0.01 + 0 + 0.01 + 0.005 + 0.01) / 5
    assert out["normal_mean_abs_r"] == pytest.approx(normal, abs=TOL)
    assert out["multiple"] == pytest.approx(0.0275 / normal, abs=TOL)


def test_earnings_keeps_the_last_12_and_needs_4() -> None:
    idx = pd.bdate_range("2023-01-02", periods=400)
    r = s([0.001] * 400, idx)
    rm = s([0.0] * 400, idx)
    out = m.earnings_reaction(r, rm, list(idx[10::20]), latest=idx[-1])
    assert out["n"] == 12 and [e.session for e in out["events"]] == list(idx[10::20][-12:])
    few = m.earnings_reaction(r, rm, list(idx[10:13]), latest=idx[-1])
    assert few["status"] == "insufficient" and few["n"] == 3


def test_normal_days_are_the_last_three_years_only() -> None:
    idx = days(
        "2023-12-06",
        "2023-12-08",
        "2025-12-01",
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
        "2026-12-07",
    )
    r = s([0.5, 0.01, 0.02, 0.1, 0.1, 0.1, 0.1, 0.03], idx)
    rm = s([0.0] * 8, idx)
    out = m.earnings_reaction(r, rm, list(idx[3:7]), latest=idx[-1])
    # 6 Dec 2023 is more than 3 years before 7 Dec 2026: left out; 8 Dec 2023 is in.
    assert out["normal_mean_abs_r"] == pytest.approx((0.01 + 0.02 + 0.03) / 3, abs=TOL)


# --- Metric 2 -------------------------------------------------------------------------------


def test_annual_volatility() -> None:
    ell = s([0.01, -0.02, 0.03, 0.0], CAL[:4])
    sigma, obs = m.annual_volatility(ell, window=4, min_obs=3)
    # mean 0.005; squared deviations 2.5e-5, 6.25e-4, 6.25e-4, 2.5e-5; / (n - 1) = 3
    assert obs == 4
    assert sigma == pytest.approx(math.sqrt(1.3e-3 / 3) * math.sqrt(252), abs=TOL)
    assert math.isnan(m.annual_volatility(ell, window=4, min_obs=5)[0])
    # Only the last `window` sessions count.
    assert m.annual_volatility(s([9.0] + list(ell), CAL), window=4, min_obs=3)[0] == sigma


def test_beta() -> None:
    rm = s([0.01, -0.005, 0.01, 0.002], CAL[:4])
    r = s([0.02, -0.01, 0.03, 0.0], CAL[:4])
    b = m.beta(r, rm, n=4, min_obs=3)
    # means 0.01 and 0.00425; deviations (0.01, -0.02, 0.02, -0.01), (0.00575, -0.00925,
    # 0.00575, -0.00225)
    cov = (0.01 * 0.00575 + 0.02 * 0.00925 + 0.02 * 0.00575 + 0.01 * 0.00225) / 3
    var_m = (2 * 0.00575**2 + 0.00925**2 + 0.00225**2) / 3
    var_r = (0.01**2 + 0.02**2 + 0.02**2 + 0.01**2) / 3
    assert b.obs == 4
    assert b.beta == pytest.approx(cov / var_m, abs=TOL)
    assert b.rho == pytest.approx(cov / math.sqrt(var_r * var_m), abs=TOL)
    assert b.r2 == pytest.approx(b.rho**2, abs=TOL)


def test_beta_of_a_leveraged_copy_is_exact() -> None:
    rm = s([0.01, -0.005, 0.01, 0.002, np.nan], CAL)
    r = s([np.nan, -0.01, 0.02, 0.004, 0.5], CAL)  # 2 x the market where both exist
    b = m.beta(r, rm, n=252, min_obs=3)
    assert b.obs == 3 and b.beta == pytest.approx(2.0, abs=TOL)
    assert b.rho == pytest.approx(1.0, abs=TOL) and b.r2 == pytest.approx(1.0, abs=TOL)
    assert math.isnan(m.beta(r, rm, min_obs=4).beta)


# --- Metric 3 -------------------------------------------------------------------------------


def test_year_start_and_ytd() -> None:
    cal = days("2025-12-30", "2025-12-31", "2026-01-02", "2026-01-05")
    assert m.year_start(cal, cal[-1]) == pd.Timestamp("2025-12-31")
    assert m.year_start(cal[:2], cal[1]) is None
    tr = s([1.0, 1.25, 1.3, 1.5], cal)
    assert m.ytd_return(tr, cal[1]) == ("ok", pytest.approx(1.5 / 1.25 - 1, abs=TOL))
    # No price on Y0 itself: the last one before it.
    gap = s([1.0, np.nan, 1.3, 1.5], cal)
    assert m.ytd_return(gap, cal[1])[1] == pytest.approx(0.5, abs=TOL)
    assert m.ytd_return(tr.iloc[2:], cal[1])[0] == "listed_after"
    assert m.ytd_return(tr, None)[0] == "no_data"


def test_sector_index() -> None:
    a = s([np.nan, 0.1, -0.1, 0.02], CAL[:4])
    b = s([np.nan, 0.2, np.nan, 0.6], CAL[:4])  # +60% without a split: bad data
    c = s([np.nan, np.nan, np.nan, 0.7], CAL[:4])  # +70% on a split day: kept
    out = m.sector_index({1: a, 2: b, 3: c}, CAL, splits={(3, CAL[3])})
    # base 100; then mean(0.1, 0.2) = 0.15; then -0.1 (one stock); then mean(0.02, 0.7)
    assert out.level.tolist() == pytest.approx(
        [100, 115, 115 * 0.9, 115 * 0.9 * 1.36, 115 * 0.9 * 1.36], abs=TOL
    )
    assert out.n.tolist() == [0, 2, 1, 2, 0]
    assert out.exclusions == [(2, CAL[3], pytest.approx(0.6))]


def test_percentile_rank() -> None:
    assert m.percentile_rank(0.10, [0.05, 0.2, 0.10, -0.3, np.nan]) == (
        pytest.approx(100 * (2 + 0.5) / 4),
        4,
    )
    assert math.isnan(m.percentile_rank(0.1, [])[0])


# --- Metric 4 -------------------------------------------------------------------------------


DD_IDX = pd.bdate_range("2026-01-05", periods=6)


def test_drawdown_with_recovery() -> None:
    tr = s([1.0, 1.2, 0.9, 1.0, 1.3, 1.1], DD_IDX)
    out = m.drawdown(tr)
    assert out["max_dd"] == pytest.approx(0.9 / 1.2 - 1, abs=TOL)
    assert (out["peak"], out["trough"], out["recovery"]) == (DD_IDX[1], DD_IDX[2], DD_IDX[4])
    assert out["current"] == pytest.approx(1.1 / 1.3 - 1, abs=TOL)
    assert out["dd"].tolist() == pytest.approx(
        [0, 0, 0.9 / 1.2 - 1, 1.0 / 1.2 - 1, 0, 1.1 / 1.3 - 1], abs=TOL
    )


def test_drawdown_not_recovered_and_never_down() -> None:
    out = m.drawdown(s([1.0, 1.2, 0.9, 1.0, 1.1, 1.15], DD_IDX))
    assert out["recovery"] is None and out["trough"] == DD_IDX[2]
    up = m.drawdown(s([1, 2, 3, 4, 5, 6], DD_IDX))
    assert up["max_dd"] == 0 and up["peak"] is None and up["current"] == 0


def test_drawdown_window_is_five_years() -> None:
    idx = days("2020-01-02", "2021-12-01", "2026-12-01")
    out = m.drawdown(s([10.0, 1.0, 0.5], idx))
    # 2 Jan 2020 is more than 5 years before 1 Dec 2026, so the peak is 1 Dec 2021.
    assert out["from"] == idx[1] and out["max_dd"] == pytest.approx(-0.5, abs=TOL)


def test_weekly_last() -> None:
    idx = days("2026-01-05", "2026-01-07", "2026-01-09", "2026-01-12", "2026-01-13")
    w = m.weekly_last(s([1, 2, 3, 4, 5], idx))
    assert list(w.index) == [idx[2], idx[4]] and w.tolist() == [3, 5]


# --- Metric 5 -------------------------------------------------------------------------------


def test_volume_z() -> None:
    vol = s([100, 100, 200, 100, 800], CAL)
    z = m.volume_z(vol, lookback=4, min_prior=3)
    assert z.iloc[:3].isna().all()  # fewer than 3 prior sessions
    # t = 8 Jan: prior ln 100, ln 100, ln 200
    prior = [math.log(100), math.log(100), math.log(200)]
    mu = sum(prior) / 3
    sd = math.sqrt(sum((x - mu) ** 2 for x in prior) / 2)
    assert z.iloc[3] == pytest.approx((math.log(100) - mu) / sd, abs=TOL)
    prior = [math.log(100), math.log(100), math.log(200), math.log(100)]
    mu = sum(prior) / 4
    sd = math.sqrt(sum((x - mu) ** 2 for x in prior) / 3)
    assert z.iloc[4] == pytest.approx((math.log(800) - mu) / sd, abs=TOL)


def test_volume_spikes_explained_by_t_or_t_minus_1() -> None:
    idx = pd.bdate_range("2026-01-05", periods=6)
    vol = s([100, 110, 90, 100, 105, 5000], idx)
    # z on the last session: prior ln volumes of 100, 110, 90, 100, 105
    prior = [math.log(v) for v in (100, 110, 90, 100, 105)]
    mu = sum(prior) / 5
    sd = math.sqrt(sum((x - mu) ** 2 for x in prior) / 4)
    for events, explained in (
        ({idx[5]}, True),
        ({idx[4]}, True),
        ({idx[3]}, False),
        (set(), False),
    ):
        out = m.volume_spikes(vol, events, lookback=5, min_prior=4)
        assert out["sessions"] == 2  # z exists from the 5th session on
        [(t, z, v, why)] = out["spikes"]
        assert (t, v, why) == (idx[5], 5000, explained)
        assert z == pytest.approx((math.log(5000) - mu) / sd, abs=TOL)
        assert out["share_explained"] == (1.0 if explained else 0.0)
    calm = m.volume_spikes(vol.iloc[:5], set(), lookback=5, min_prior=4)
    assert calm["spikes"] == [] and math.isnan(calm["share_explained"])
    none = m.volume_spikes(vol.iloc[:3], set(), lookback=5, min_prior=4)
    assert none["status"] == "insufficient"


def test_zero_volume_is_missing_not_minus_infinity() -> None:
    z = m.volume_z(s([100, 0, 100, 100, 100], CAL), lookback=4, min_prior=2)
    assert math.isnan(z.iloc[1]) and np.isfinite(z.dropna()).all()


def test_liquid_uses_only_earlier_sessions_and_ignores_splits() -> None:
    index = pd.bdate_range("2026-01-01", periods=80)
    close = pd.Series(10.0, index=index)
    volume = pd.Series(50_000.0, index=index)  # $500,000 a day
    volume.iloc[40:] = 200_000.0  # then $2 million
    ok = m.liquid(close, volume)
    assert not ok.iloc[:40].any() and ok.iloc[-1]
    # Session 72 is the first whose 63 previous sessions (9-71) hold a majority (32) of $2
    # million days, so that their median is $2 million.
    assert int(np.argmax(ok.to_numpy())) == 72
    # A 10-for-1 split divides past prices by 10 and multiplies past volumes by 10.
    pd.testing.assert_series_equal(m.liquid(close / 10, volume * 10), ok)
    # Unknown before 10 sessions of history.
    rich = m.liquid(close, volume * 100)
    assert not rich.iloc[: m.LIQUID_MIN_OBS].any() and rich.iloc[m.LIQUID_MIN_OBS]
