"""The risk and outlook models (SPEC §6.7) against hand-worked numbers."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from jobs.scores import models as sm

BASE = {
    "total_assets": 1000.0,
    "total_liabilities": 600.0,
    "current_assets": 400.0,
    "current_liabilities": 200.0,
    "retained_earnings": 300.0,
    "operating_income": 100.0,
    "revenue": 1500.0,
    "equity": 400.0,
}


def test_altman_z_for_a_manufacturer() -> None:
    # X1 .2, X2 .3, X3 .1, X4 900/600 = 1.5, X5 1.5:
    # 1.2(.2) + 1.4(.3) + 3.3(.1) + .6(1.5) + 1.0(1.5) = 3.39
    z = sm.altman(BASE, 900.0, manufacturer=True)
    assert z["status"] == "ok" and z["model"] == "z"
    assert z["z"] == pytest.approx(3.39)
    assert z["zone"] == "safe"
    assert sm.altman(BASE, 100.0, manufacturer=True)["zone"] == "grey"  # 2.59
    poor = dict(BASE, retained_earnings=-400.0, operating_income=-50.0)
    assert sm.altman(poor, 100.0, manufacturer=True)["zone"] == "distress"


def test_altman_z2_for_everyone_else_and_missing_inputs() -> None:
    # 6.56(.2) + 3.26(.3) + 6.72(.1) + 1.05(400/600) = 3.662
    z = sm.altman(BASE, None, manufacturer=False)
    assert z["model"] == "z2" and z["z"] == pytest.approx(3.662, abs=1e-3)
    assert z["zone"] == "safe"
    assert sm.altman({k: v for k, v in BASE.items() if k != "retained_earnings"}, 900.0,
                     manufacturer=True) == {"status": "missing"}  # fmt: skip
    assert sm.altman(BASE, None, manufacturer=True) == {"status": "missing"}


def _year(**kw: float) -> dict[str, float]:
    y = {
        "total_assets": 1000.0,
        "net_income": 50.0,
        "cfo": 80.0,
        "long_term_debt": 300.0,
        "current_assets": 400.0,
        "current_liabilities": 200.0,
        "gross_profit": 400.0,
        "revenue": 1000.0,
    }
    y.update(kw)
    return y


def test_piotroski_counts_the_nine_tests() -> None:
    fy2 = _year()
    fy1 = _year()
    better = _year(
        net_income=70.0, cfo=120.0, long_term_debt=200.0, current_assets=500.0,
        gross_profit=450.0, revenue=1100.0,
    )  # fmt: skip
    f = sm.piotroski(better, fy1, fy2, 100.0, 100.0)
    assert f["status"] == "ok" and f["score"] == 9 and f["band"] == "strong"
    worse = _year(
        net_income=-20.0, cfo=-30.0, long_term_debt=500.0, current_assets=300.0,
        gross_profit=300.0, revenue=900.0,
    )  # fmt: skip
    f = sm.piotroski(worse, fy1, fy2, 120.0, 100.0)
    # Every test fails: losses, cash burn, more debt, more shares, thinner margins.
    assert f["score"] == 0 and f["band"] == "weak"
    assert all(v is False for v in f["signals"].values())


def test_piotroski_needs_every_input() -> None:
    f = sm.piotroski(_year(), _year(), None, None, 100.0)
    assert f == {"status": "missing", "missing": ["no_new_shares"]}
    assert sm.piotroski(_year(), None, None, 1.0, 1.0) == {"status": "missing"}


def test_beneish_neutral_indices_and_flag() -> None:
    fy1 = {
        "revenue": 1000.0, "gross_profit": 400.0, "receivables": 100.0,
        "current_assets": 400.0, "ppe_net": 300.0, "total_assets": 1000.0,
        "d_and_a": 50.0, "current_liabilities": 200.0, "long_term_debt": 200.0,
        "net_income": 50.0, "cfo": 60.0,
    }  # fmt: skip
    # The same company a year on, with nothing changed: every index is 1, and TATA is
    # (50 - 60) / 1000 = -0.01. M = -4.84 + .92 + .528 + .404 + .892 + .115 - .172
    #   + 4.679(-.01) - .327 = -2.52679
    m = sm.beneish(dict(fy1), fy1)
    assert m["status"] == "ok"
    assert m["m"] == pytest.approx(-2.527, abs=1e-3)
    assert m["flag"] is False
    assert m["neutral"] == ["sgai"]  # no SG&A reported: set to 1
    # Receivables tripled while sales stayed flat, and profit far above cash flow.
    flagged = dict(fy1, receivables=300.0, net_income=200.0, cfo=0.0)
    assert sm.beneish(flagged, fy1)["flag"] is True
    assert sm.beneish({"revenue": 1.0}, fy1)["status"] == "missing"


def test_market_risk_var_cvar_and_regime() -> None:
    rng = np.random.default_rng(1)
    calm = rng.normal(0.0005, 0.01, 700)
    wild = rng.normal(0.0, 0.03, 63)
    r = pd.Series(np.concatenate([calm, wild]))
    out = sm.market_risk(r)
    assert out["status"] == "ok" and out["obs"] == 756
    arr = r.to_numpy()[-756:]
    assert out["var95"] == pytest.approx(np.quantile(arr, 0.05), abs=1e-5)
    assert out["cvar95"] < out["var95"]
    assert out["regime"] == "stressed"
    assert sm.market_risk(pd.Series(calm[:100]))["status"] == "insufficient"


def test_momentum_skips_the_last_month() -> None:
    tr = pd.Series(np.linspace(100, 200, 300))
    expected = tr.iloc[-22] / tr.iloc[-253] - 1
    assert sm.momentum(tr) == pytest.approx(expected)
    assert sm.momentum(tr.iloc[:200]) is None


def test_reverse_dcf_finds_the_growth_the_price_implies() -> None:
    r = sm.discount_rate(1.2)
    assert r == pytest.approx(0.043 + 1.2 * 0.05)
    ev = sm.dcf_value(100.0, 0.08, r)
    out = sm.reverse_dcf(100.0, ev, 1.2)
    assert out["status"] == "ok"
    assert out["implied_growth"] == pytest.approx(0.08, abs=1e-4)
    assert sm.discount_rate(5.0) == pytest.approx(0.043 + 2.0 * 0.05)  # beta capped
    assert sm.reverse_dcf(-5.0, 1000.0, 1.0)["status"] == "negative_fcf"
    assert sm.reverse_dcf(100.0, 1e15, 1.0)["status"] == "above_range"
    assert sm.reverse_dcf(None, 1000.0, 1.0)["status"] == "missing"


def test_free_cash_flow_and_enterprise_value() -> None:
    items = {"cfo": 120.0, "capex": 20.0, "debt": 300.0, "cash": 50.0,
             "short_term_investments": 25.0}  # fmt: skip
    assert sm.free_cash_flow(items) == 100.0
    assert sm.enterprise_value(1000.0, items) == 1225.0
    assert sm.enterprise_value(None, items) is None


def test_trend_growth_pace_and_margins() -> None:
    years = [
        (2025, {"revenue": 1320.0, "operating_income": 198.0, "cfo": 200.0, "capex": 50.0}),
        (2024, {"revenue": 1100.0, "operating_income": 154.0}),
        (2023, {"revenue": 1050.0, "operating_income": 136.5}),
        (2022, {"revenue": 1000.0, "operating_income": 120.0}),
    ]
    t = sm.trend(years)
    assert t["status"] == "ok"
    assert [y["growth"] for y in t["years"]] == [0.2, pytest.approx(0.0476, abs=1e-4), 0.05, None]
    assert t["pace"] == "accelerating"
    assert t["cagr"] == pytest.approx((1.32) ** (1 / 3) - 1, abs=1e-4)
    assert t["margin_change"] == pytest.approx(0.15 - 0.12)
    assert t["years"][0]["fcf"] == 150.0
    assert sm.trend(years[:1]) == {"status": "missing"}
    assert math.isclose(t["years"][-1]["op_margin"], 0.12)
